import json
import os
import subprocess
from pathlib import Path

import pytest

from servus.core.config import UserError
from servus.infrastructure.persistence.store import Store


def create(client, title="Delete fixture"):
    response = client.post("/api/text/chats", json={"title": title, "assistant_enabled": False})
    assert response.status_code == 201
    return response.json()


def delete(client, chat, confirmation=None):
    return client.request(
        "DELETE", f"/api/text/chats/{chat['id']}", json={"confirmation": confirmation or chat["title"]}
    )


@pytest.mark.parametrize("archived", [False, True])
def test_delete_is_permanent_and_repairs_references_but_keeps_models_projects_and_copies(
    client, app, tmp_path, archived
):
    store = app.state.store
    chat = create(client)
    shared = create(client, "Reference consumer")
    client.patch(f"/api/text/chats/{shared['id']}", json={"context_chat_ids": [chat["id"]]})
    folder = Path(chat["folder"])
    (folder / "attachments").mkdir()
    image = folder / "attachments/screen.png"
    image.write_bytes(b"fixture")
    store.put("chat_attachment", {"id": "attached", "chat_id": chat["id"], "path": str(image)})
    chat["messages"] = [{"id": "user", "role": "user", "content": "Private message", "status": "completed"}]
    app.state.chats.persist(chat)
    copy = client.post(f"/api/text/chats/{chat['id']}/copy", json={}).json()
    copy_folder = Path(copy["folder"])
    model = tmp_path / "model.gguf"
    model.write_bytes(b"kept model")
    store.put("text_model", {"id": "kept", "path": str(model)})
    project = tmp_path / "project"
    project.mkdir()
    output = project / "download.txt"
    output.write_text("kept download")
    store.put("project", {"id": "project", "folder": str(project)})
    store.put("job", {"id": "root", "status": "completed", "payload": {"chat_id": chat["id"]}})
    store.put("job", {"id": "child", "status": "completed", "parent_job_id": "root"})
    store.put("job", {"id": "unrelated", "status": "completed"})
    actor = {"source": "assistant", "chat_id": chat["id"]}
    store.put("tool_event", {"id": "event", "status": "completed", "actor": actor})
    store.put("tool_request", {"id": "request", "event_id": "event", "result": "private"})
    store.put("approval", {"id": "approval", "actor": actor})
    if archived:
        assert client.patch(f"/api/text/chats/{chat['id']}", json={"archived": True}).status_code == 200
    preview = client.get(f"/api/text/chats/{chat['id']}/deletion").json()
    assert preview["messages"] == preview["attachments"] == preview["referencing_chats"] == 1
    assert preview["tasks"] == 2
    response = delete(client, chat)
    assert response.status_code == 200, response.text
    assert response.json() == {"deleted": True, "cleanup_pending": False}
    assert not folder.exists()
    with pytest.raises(UserError):
        store.get("chat", chat["id"])
    assert store.get("chat", shared["id"])["context_chat_ids"] == []
    assert json.loads((Path(shared["folder"]) / "chat.json").read_text())["context_chat_ids"] == []
    assert store.get("chat", copy["id"])["messages"][0]["content"] == "Private message"
    assert copy_folder.exists() and list((copy_folder / "attachments").iterdir())
    assert model.read_bytes() == b"kept model" and output.read_text() == "kept download"
    assert {row["id"] for row in store.list("job")} == {"unrelated"}
    assert not store.list("tool_event") and not store.list("tool_request") and not store.list("approval")
    assert all(row["chat_id"] == copy["id"] for row in store.list("chat_attachment"))


def test_wrong_confirmation_changes_nothing(client, app):
    chat = create(client)
    assert delete(client, chat, "wrong").status_code == 400
    assert app.state.store.get("chat", chat["id"]) == chat
    assert Path(chat["folder"]).exists()


@pytest.mark.parametrize("reference", [False, True])
def test_active_work_blocks_deletion(client, app, reference):
    chat = create(client)
    payload = {"snapshot": {"sources": [{"id": chat["id"]}]}} if reference else {"chat_id": chat["id"]}
    app.state.store.put("job", {"id": "running", "status": "running", "payload": payload})
    response = delete(client, chat)
    assert response.status_code == 400 and "tasks using this chat" in response.text
    assert Path(chat["folder"]).exists()


def test_failed_filesystem_cleanup_replays_on_reopen(client, app, monkeypatch):
    chat = create(client)
    import servus.infrastructure.persistence.file_intents as intents

    with monkeypatch.context() as patch:
        patch.setattr(intents.shutil, "rmtree", lambda _: (_ for _ in ()).throw(PermissionError("locked")))
        response = delete(client, chat)
    assert response.status_code == 200 and response.json()["cleanup_pending"] is True
    assert Path(chat["folder"]).exists()
    assert all(row["id"] != chat["id"] for row in app.state.store.list("chat"))
    reopened = Store(app.state.store.settings)
    try:
        assert not Path(chat["folder"]).exists()
        assert reopened.db.execute("SELECT count(*) FROM file_deletes").fetchone()[0] == 0
    finally:
        reopened.close()


def test_model_inside_chat_folder_prevents_deletion(client, app):
    chat = create(client)
    weight = Path(chat["folder"]) / "model.gguf"
    weight.write_bytes(b"keep")
    app.state.store.put("text_model", {"id": "nested", "path": str(weight)})
    assert delete(client, chat).status_code == 400
    assert weight.read_bytes() == b"keep"


def test_tampered_folder_prevents_deletion(client, app, tmp_path):
    chat = create(client)
    original = chat["folder"]
    chat["folder"] = str(tmp_path)
    app.state.store.put("chat", chat)
    assert delete(client, chat).status_code == 400
    assert Path(original).exists()


def test_linked_chat_file_cannot_delete_external_target(client, tmp_path):
    chat = create(client)
    outside = tmp_path / "outside.txt"
    outside.write_text("keep")
    try:
        os.symlink(outside, Path(chat["folder"]) / "link.txt")
    except OSError:
        pytest.skip("Creating symlinks needs Windows Developer Mode")
    assert delete(client, chat).status_code == 400
    assert outside.read_text() == "keep"


@pytest.mark.skipif(os.name != "nt", reason="Windows junction safety")
def test_windows_junction_cannot_delete_external_folder(client, tmp_path):
    chat = create(client)
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "keep.txt").write_text("keep")
    link = Path(chat["folder"]) / "junction"
    result = subprocess.run(
        ["cmd", "/c", "mklink", "/J", str(link), str(outside)],
        capture_output=True,
        creationflags=subprocess.CREATE_NO_WINDOW,
    )
    assert result.returncode == 0, result.stderr
    try:
        assert delete(client, chat).status_code == 400
        assert (outside / "keep.txt").read_text() == "keep"
    finally:
        os.rmdir(link)  # Removes only this junction, never traverses its target.


def test_catalogue_failure_rolls_back_reference_updates_and_keeps_folder(client, app):
    chat = create(client)
    other = create(client, "Linked")
    client.patch(f"/api/text/chats/{other['id']}", json={"context_chat_ids": [chat["id"]]})
    store = app.state.store
    store.db.execute(
        "CREATE TRIGGER reject_chat_delete BEFORE DELETE ON records WHEN OLD.kind='chat' BEGIN SELECT RAISE(ABORT, 'fixture disk failure'); END"
    )
    store.db.commit()
    try:
        with pytest.raises(Exception, match="fixture disk failure"):
            app.state.chats.deletion.delete(chat["id"], chat["title"])
        assert store.get("chat", other["id"])["context_chat_ids"] == [chat["id"]]
        assert store.get("chat", chat["id"])["title"] == chat["title"]
        assert Path(chat["folder"]).exists()
        assert store.db.execute("SELECT count(*) FROM file_deletes").fetchone()[0] == 0
    finally:
        store.db.execute("DROP TRIGGER reject_chat_delete")
        store.db.commit()


def picture(app, project, identity):
    path = Path(project["folder"]) / "outputs" / f"{identity}.png"
    path.write_bytes(b"png")
    record = {"id": identity, "project_id": project["id"], "filename": path.name, "created_at": "2026-01-01"}
    app.state.store.put("output", record)
    return path


def test_the_files_and_pictures_of_a_chat_can_go_with_it(client, app):
    store, files = app.state.store, app.state.chats.files
    project = client.post("/api/projects", json={"name": "Chat pictures"}).json()
    chat, other = create(client), create(client, "Other")
    mine = files.save("mine.txt", b"mine", origin="made", chat_id=chat["id"])
    shared = files.save("shared.txt", b"shared", origin="added", chat_id=chat["id"])
    theirs = files.save("theirs.txt", b"theirs", origin="made", chat_id=other["id"])
    gone, stays = picture(app, project, "gone"), picture(app, project, "stays")
    action = {"tool": "create_image", "arguments": {}, "status": "completed", "result": {"images": ["gone"]}}
    chat["messages"] = [
        {"id": "a", "role": "assistant", "content": "", "status": "completed", "actions": [action]}
    ]
    other["messages"] = [
        {"id": "u", "role": "user", "content": "", "status": "completed", "files": [{"id": shared["id"]}]}
    ]
    app.state.chats.persist(chat)
    app.state.chats.persist(other)
    preview = client.get(f"/api/text/chats/{chat['id']}/deletion").json()
    assert (preview["files"], preview["pictures"]) == (1, 1)
    response = client.request(
        "DELETE", f"/api/text/chats/{chat['id']}", json={"confirmation": chat["title"], "files": True}
    )
    assert response.status_code == 200, response.text
    assert not (files.root / "mine.txt").exists() and not gone.exists() and stays.exists()
    assert {row["id"] for row in files.list()} == {shared["id"], theirs["id"]}
    # The shared file now belongs to the chat that still shows it.
    assert store.get("file", shared["id"])["chat_id"] == other["id"]
    assert mine["id"] not in json.dumps(files.list())


def test_kept_files_are_not_called_leftovers_but_older_ones_are(client, app):
    files = app.state.chats.files
    chat = create(client)
    files.save("kept.txt", b"kept", origin="made", chat_id=chat["id"])
    files.save("old.txt", b"old", origin="made", chat_id="deleted-long-ago")
    assert delete(client, chat).status_code == 200
    listed = {row["name"]: row["leftover"] for row in client.get("/api/files").json()}
    assert listed == {"kept.txt": False, "old.txt": True}


def test_a_file_open_in_another_program_stops_the_deletion_with_a_reason(client, app, monkeypatch):
    chat = create(client)
    app.state.chats.files.save("open.xlsx.txt", b"open", origin="made", chat_id=chat["id"])
    unlink = Path.unlink

    def locked(path, *args, **options):
        if path.name.startswith("open"):
            raise PermissionError("in use")
        return unlink(path, *args, **options)

    monkeypatch.setattr(Path, "unlink", locked)
    response = client.request(
        "DELETE", f"/api/text/chats/{chat['id']}", json={"confirmation": chat["title"], "files": True}
    )
    assert response.status_code == 400 and "open in another program" in response.text
    assert app.state.store.get("chat", chat["id"])
