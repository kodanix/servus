import os
import zipfile

import pytest

from servus.core.config import UserError
from servus.modules.folders.service import SharedFolders


@pytest.fixture
def shared(app, tmp_path):
    folders = app.state.services.folders
    home = tmp_path / "work"
    (home / "reports").mkdir(parents=True)
    (home / "reports" / "a.txt").write_text("alpha", encoding="utf-8")
    (home / "notes.txt").write_text("hello", encoding="utf-8")
    (tmp_path / "secret.txt").write_text("private", encoding="utf-8")
    return folders, home, folders.share(str(home))["id"]


def test_assistant_must_ask_and_only_a_person_can_allow(client, app, tmp_path):
    folders = app.state.services.folders
    tools = app.state.services.app_tools
    chat = client.post("/api/text/chats", json={"title": "Files", "assistant_enabled": True}).json()
    app.state.store.put(
        "chat",
        {**app.state.store.get("chat", chat["id"]), "messages": [{"role": "user", "content": "Zip it"}]},
    )
    actor = {"source": "assistant", "chat_id": chat["id"], "message_id": "m"}
    trip = tmp_path / "trip"
    (trip / "photos").mkdir(parents=True)
    (trip / "photos" / "a.jpg").write_bytes(b"picture")
    (trip / "notes.txt").write_text("packing", encoding="utf-8")

    assert tools.invoke("list_shared_folders", {}, actor)["folders"] == []
    # Using a path that is not shared does nothing except put a question to the person.
    for name, arguments in (
        ("folder_zip", {"path": str(trip / "photos"), "destination": str(trip / "photos.zip")}),
        ("folder_read_text", {"path": str(trip / "notes.txt")}),
        ("folder_copy", {"source": str(trip / "notes.txt"), "destination": str(trip / "copy.txt")}),
        ("request_folder_access", {"path": str(trip), "reason": "Words from the model."}),
    ):
        waiting = tools.invoke(name, arguments, actor)
        assert waiting["status"] == "waiting_for_permission" and waiting["folder"] == str(trip)
    assert folders.list() == [] and sorted(item.name for item in trip.iterdir()) == ["notes.txt", "photos"]
    assert not [name for name in tools.tools if "decide" in name or "allow" in name or name == "share_folder"]

    pending = client.get("/api/folders/requests", params={"chat_id": chat["id"]}).json()
    assert [(row["path"], row["reason"]) for row in pending] == [(str(trip), "Zip it")]
    denied = client.post(f"/api/folders/requests/{pending[0]['id']}", json={"allow": False}).json()
    assert denied["status"] == "denied" and folders.list() == []

    asked = tools.invoke("folder_list", {"path": str(trip)}, actor)
    allowed = client.post(f"/api/folders/requests/{asked['request_id']}", json={"allow": True}).json()
    assert allowed["folder"]["path"] == str(trip)
    assert tools.invoke("list_shared_folders", {}, actor)["folders"] == [{"name": "trip", "path": str(trip)}]

    # Now the same calls work, with full or short paths, and stay inside the folder.
    assert tools.invoke("folder_zip", {"path": str(trip / "photos")}, actor)["created"] == "photos.zip"
    assert (trip / "photos.zip").is_file()
    for name, arguments in (
        ("folder_copy", {"source": str(trip / "photos"), "destination": str(trip / "fake.zip")}),
        ("folder_move", {"source": str(trip / "photos"), "destination": str(trip / "fake.zip")}),
        ("folder_create", {"path": str(trip / "fake.zip")}),
    ):
        with pytest.raises(UserError, match="folder_zip"):
            tools.invoke(name, arguments, actor)
    tools.invoke("folder_copy", {"source": "notes.txt", "destination": str(trip / "copy.txt")}, actor)
    assert (trip / "copy.txt").read_text(encoding="utf-8") == "packing"
    assert tools.invoke("folder_read_text", {"path": str(trip / "copy.txt")}, actor)["text"] == "packing"
    names = [row["name"] for row in tools.invoke("folder_list", {"path": str(trip)}, actor)["items"]]
    assert names == ["photos", "copy.txt", "notes.txt", "photos.zip"]
    (tmp_path / "other").mkdir()
    outside = tools.invoke("folder_read_text", {"path": str(trip / ".." / "other" / "x.txt")}, actor)
    assert outside["status"] == "waiting_for_permission" and outside["folder"] == str(tmp_path / "other")

    # Saved agents and outside MCP clients never reach a person's folders.
    for source in ("mcp", "agent"):
        with pytest.raises(UserError, match="only in a Servus chat"):
            tools.tools["folder_list"].handler(
                tools.tools["folder_list"].schema(path=str(trip)), {"source": source}
            )
    shared = client.get("/api/folders").json()
    client.delete(f"/api/folders/{shared[0]['id']}")
    assert tools.invoke("folder_list", {"path": str(trip)}, actor)["status"] == "waiting_for_permission"


def test_copy_move_zip_stay_inside_and_never_overwrite(shared, tmp_path):
    folders, home, identity = shared
    assert [row["name"] for row in folders.entries(identity)["items"]] == ["reports", "notes.txt"]
    assert folders.read_text(identity, "notes.txt")["text"] == "hello"

    folders.copy(identity, "reports", identity, "reports copy")
    assert (home / "reports copy" / "a.txt").read_text(encoding="utf-8") == "alpha"
    folders.make_folder(identity, "archive/2026")
    folders.move(identity, "notes.txt", identity, "archive/2026/notes.txt")
    assert not (home / "notes.txt").exists() and (home / "archive/2026/notes.txt").is_file()
    folders.write_text(identity, "new.txt", "written")
    made = folders.zip(identity, "reports", "reports")
    assert made["created"] == "reports.zip"
    with zipfile.ZipFile(home / "reports.zip") as archive:
        assert archive.namelist() == ["reports/a.txt"]

    for action in (
        lambda: folders.write_text(identity, "new.txt", "again"),
        lambda: folders.copy(identity, "reports", identity, "reports copy"),
        lambda: folders.zip(identity, "reports", "reports.zip"),
        lambda: folders.make_folder(identity, "archive"),
    ):
        with pytest.raises(UserError, match="already exists"):
            action()
    assert (home / "new.txt").read_text(encoding="utf-8") == "written"

    for path in ("../secret.txt", "/etc/passwd", "reports/../../secret.txt", "C:/Windows"):
        with pytest.raises(UserError):
            folders.read_text(identity, path)
    with pytest.raises(UserError):
        folders.copy(identity, "reports", identity, "../stolen")
    with pytest.raises(UserError, match="inside itself"):
        folders.copy(identity, "reports", identity, "reports/inner")
    assert not (tmp_path / "stolen").exists()


@pytest.mark.skipif(os.name == "nt", reason="Creating links needs extra rights on Windows.")
def test_links_never_lead_out_of_a_shared_folder(shared, tmp_path):
    folders, home, identity = shared
    (home / "escape").symlink_to(tmp_path)
    (home / "reports" / "link.txt").symlink_to(tmp_path / "secret.txt")
    with pytest.raises(UserError, match="outside"):
        folders.read_text(identity, "escape/secret.txt")
    with pytest.raises(UserError, match="outside"):
        folders.read_text(identity, "reports/link.txt")
    assert "escape" not in [row["name"] for row in folders.entries(identity)["items"]]
    folders.zip(identity, "reports", "safe.zip")
    with zipfile.ZipFile(home / "safe.zip") as archive:
        assert archive.namelist() == ["reports/a.txt"]
    folders.copy(identity, "reports", identity, "copied")
    assert sorted(item.name for item in (home / "copied").iterdir()) == ["a.txt"]


def test_broad_and_private_places_cannot_be_shared(app, settings, tmp_path):
    folders = app.state.services.folders
    file = tmp_path / "file.txt"
    file.write_text("x", encoding="utf-8")
    for path in (tmp_path.anchor, "relative/folder", str(file), str(tmp_path / "missing")):
        with pytest.raises(UserError):
            folders.share(path)
    for path in (settings.data_dir, settings.data_dir.parent, settings.projects_dir / "inner"):
        path.mkdir(parents=True, exist_ok=True)
        with pytest.raises(UserError, match="own data"):
            folders.share(str(path))
    assert SharedFolders(folders.store).list() == []
