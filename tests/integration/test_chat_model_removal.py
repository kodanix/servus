import json
import os
import time
from pathlib import Path

import pytest

from servus.core.config import UserError
from servus.core.starter_models import GALLERY, gallery
from servus.modules.chat.profile_schemas import Profile
from servus.modules.chat.profiles import Profiles
from servus.modules.chat.schemas import ChatCreate
from servus.modules.extensions.schemas import Skill

ITEM = GALLERY[0]


@pytest.fixture(autouse=True)
def fixture_limits(monkeypatch):
    # Fixture files are not real GGUF weights, so read limits from the saved record instead.
    monkeypatch.setattr(
        "servus.modules.chat.memory.model_limits", lambda model: (model.get("context_window", 8192), 0)
    )


def downloaded(app, item=ITEM, model_id="downloaded", content=b"x" * 4096):
    """A model as the one-click gallery leaves it: one file in a Servus-made folder."""
    root = app.state.text_models.root
    folder = root / (item["repo"].replace("/", "--") + "--" + item["revision"][:12])
    folder.mkdir(exist_ok=True)
    path = folder / item["filename"]
    path.write_bytes(content)
    return app.state.store.put(
        "text_model",
        {
            "id": model_id,
            "name": item["filename"].removesuffix(".gguf"),
            "path": str(path),
            "family": "qwen3",
            "size_bytes": len(content),
            "format": "GGUF",
            "backend": "llama.cpp",
            "context_window": 8192,
            "max_output_tokens": 16384,
            "license": item["license"],
            "source": "huggingface",
            "repo": item["repo"],
            "revision": item["revision"],
            "filename": item["filename"],
        },
    )


def in_place(app, tmp_path, model_id="mine", **changes):
    """A model added from "Local file or folder": it stays where the person keeps it."""
    path = tmp_path / "my-models" / "mine.gguf"
    path.parent.mkdir(exist_ok=True)
    path.write_bytes(b"my own model")
    record = {
        "id": model_id,
        "name": "mine.gguf",
        "path": str(path),
        "family": "llama",
        "size_bytes": 12,
        "format": "GGUF",
        "backend": "llama.cpp",
        "context_window": 2048,
        "max_output_tokens": 1024,
        "license": "User supplied",
        "source": "local",
        "repo": None,
        **changes,
    }
    return app.state.store.put("text_model", record)


def remove(client, model_id):
    return client.delete(f"/api/text/models/{model_id}")


def new_chat(client, model_id, **settings):
    chat = client.post("/api/text/chats", json={"model_id": model_id, "assistant_enabled": False}).json()
    if settings:
        response = client.patch(f"/api/text/chats/{chat['id']}", json=settings)
        assert response.status_code == 200, response.text
        chat = response.json()
    return chat


def test_removing_a_downloaded_model_deletes_its_files_and_offers_it_again(client, app, tmp_path):
    model = downloaded(app)
    path = Path(model["path"])
    in_place(app, tmp_path)
    assert gallery({}, client.get("/api/text/models").json())[0]["installed_id"] == "downloaded"

    preview = client.get("/api/text/models/downloaded/removal").json()
    assert preview["deletes_files"] is True and preview["freed_bytes"] == 4096
    assert preview["kept_path"] is None and path.exists()

    response = remove(client, "downloaded")
    assert response.status_code == 200, response.text
    assert response.json()["removed"] is True and response.json()["freed_bytes"] == 4096
    assert not path.exists() and not path.parent.exists()
    assert app.state.text_models.root.is_dir()
    assert [m["id"] for m in client.get("/api/text/models").json()] == ["mine"]
    recommended = client.get("/api/text/models/recommended").json()
    assert next(i for i in recommended if i["key"] == ITEM["key"])["installed_id"] is None
    assert remove(client, "downloaded").status_code == 400


def test_a_model_used_in_place_is_only_taken_off_the_list(client, app, tmp_path):
    model = in_place(app, tmp_path)
    preview = client.get("/api/text/models/mine/removal").json()
    assert preview["deletes_files"] is False and preview["freed_bytes"] == 0
    assert preview["kept_path"] == model["path"]
    assert remove(client, "mine").status_code == 200
    assert Path(model["path"]).read_bytes() == b"my own model"
    assert client.get("/api/text/models").json() == []


def test_only_files_servus_downloaded_into_its_folder_are_deleted(client, app, tmp_path):
    root = app.state.text_models.root
    # A file the person copied into the managed folder and added themselves is theirs.
    own = root / "copied-by-me.gguf"
    own.write_bytes(b"mine")
    in_place(app, tmp_path, "copied", path=str(own))
    assert remove(client, "copied").status_code == 200 and own.exists()

    # A catalogue path that leaves the folder, or reaches it through a link, is never followed.
    outside = tmp_path / "outside.gguf"
    outside.write_bytes(b"outside")
    escaped = downloaded(app, model_id="escaped")
    Path(escaped["path"]).unlink()
    app.state.store.put("text_model", {**escaped, "path": str(root / "x" / ".." / ".." / "outside.gguf")})
    assert client.get("/api/text/models/escaped/removal").json()["deletes_files"] is False
    assert remove(client, "escaped").status_code == 200 and outside.exists()

    target = tmp_path / "linked-target"
    target.mkdir()
    (target / ITEM["filename"]).write_bytes(b"linked")
    link = root / "linked--folder"
    try:
        os.symlink(target, link, target_is_directory=True)
    except OSError:
        pytest.skip("Symbolic links are unavailable here.")
    app.state.store.put("text_model", {**escaped, "id": "linked", "path": str(link / ITEM["filename"])})
    assert remove(client, "linked").status_code == 200
    assert (target / ITEM["filename"]).read_bytes() == b"linked"


def test_other_downloads_in_the_same_folder_are_kept(client, app):
    first = downloaded(app)
    folder = Path(first["path"]).parent
    sibling = folder / "another-variant.gguf"
    sibling.write_bytes(b"other")
    app.state.store.put(
        "text_model",
        {**first, "id": "sibling", "path": str(sibling), "filename": sibling.name, "name": "another-variant"},
    )
    assert remove(client, "downloaded").status_code == 200
    assert not Path(first["path"]).exists() and sibling.read_bytes() == b"other"
    assert app.state.store.get("text_model", "sibling")["path"] == str(sibling)


def test_a_transformers_folder_download_is_removed_whole(client, app):
    folder = app.state.text_models.root / "Qwen--Qwen3-4B--1cfa9a720891"
    folder.mkdir()
    (folder / "config.json").write_text("{}")
    (folder / "model.safetensors").write_bytes(b"w" * 100)
    app.state.store.put(
        "text_model",
        {"id": "folder", "name": "Qwen3-4B", "path": str(folder), "source": "huggingface", "repo": "Qwen/Qwen3-4B"},
    )
    assert client.get("/api/text/models/folder/removal").json()["freed_bytes"] == 102
    assert remove(client, "folder").status_code == 200
    assert not folder.exists()


def test_chats_fall_back_to_another_installed_model_and_can_still_reply(client, app, tmp_path):
    downloaded(app)
    in_place(app, tmp_path)
    chat = new_chat(client, "downloaded", max_tokens=4000, context_mode="manual", context_window=8192)
    chat["messages"] = [{"id": "old", "role": "user", "content": "Earlier question", "status": "completed"}]
    app.state.chats.persist(chat)
    other = new_chat(client, "mine")
    before = app.state.store.get("chat", chat["id"])["updated_at"]

    preview = client.get("/api/text/models/downloaded/removal").json()
    assert preview["chats"] == 1 and preview["replacement"] == {"id": "mine", "name": "mine.gguf"}
    assert remove(client, "downloaded").status_code == 200

    saved = client.get(f"/api/text/chats/{chat['id']}").json()
    assert saved["model_id"] == "mine" and saved["model_ref"] == {"kind": "local", "model_id": "mine"}
    # The old settings would be rejected by the smaller model, so they are fitted to it.
    assert saved["context_window"] == 2048 and saved["max_tokens"] == 1024
    assert saved["messages"][0]["content"] == "Earlier question"
    assert saved["updated_at"] == before
    assert json.loads((Path(saved["folder"]) / "chat.json").read_text())["model_id"] == "mine"
    assert client.get(f"/api/text/chats/{other['id']}").json()["model_id"] == "mine"

    used = []

    def reply(model, snapshot, settings, context, on_update):
        used.append(model["id"])
        return {"content": "Still here", "output_tokens": 2, "seconds": 0.1, "finish_reason": "stop"}

    app.state.chats.engine.reply = reply
    sent = client.post(f"/api/text/chats/{chat['id']}/messages", json={"content": "Are you there?"})
    assert sent.status_code == 202, sent.text
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        last = client.get(f"/api/text/chats/{chat['id']}").json()["messages"][-1]
        if last["status"] not in {"queued", "running"}:
            break
        time.sleep(0.01)
    assert last["status"] == "completed" and last["content"] == "Still here" and used == ["mine"]


def test_removing_the_last_model_leaves_chats_readable_and_asks_for_a_model(client, app):
    downloaded(app)
    chat = new_chat(client, "downloaded")
    assert client.get("/api/text/models/downloaded/removal").json()["replacement"] is None
    assert remove(client, "downloaded").status_code == 200
    saved = client.get(f"/api/text/chats/{chat['id']}").json()
    assert saved["model_id"] is None and saved["model_ref"] is None
    sent = client.post(f"/api/text/chats/{chat['id']}/messages", json={"content": "Hello"})
    assert sent.status_code == 400 and "choose a text model" in sent.json()["detail"]
    assert app.state.assistant_settings.status()["default_model_id"] is None


def test_profiles_skills_and_the_default_model_follow_the_removal(client, app, tmp_path):
    # Whichever model this computer would get as its starter is the assistant's default.
    starter = app.state.assistant_settings.starter()["repo"]
    downloaded(app, next(item for item in GALLERY if item["repo"] == starter))
    in_place(app, tmp_path)
    extensions = app.state.extensions
    shared = extensions.save_skill(
        Skill(name="Shared", content="Be brief.", enabled=True, model_ids=["downloaded", "mine"])
    )
    private = extensions.save_skill(
        Skill(name="Private", content="Be formal.", enabled=True, model_ids=["downloaded"])
    )
    profiles = Profiles(app.state.store, app.state.chats, extensions)
    profile = profiles.create(
        Profile(name="Writer", model_id="downloaded", max_tokens=4000, skill_ids=[shared["id"], private["id"]])
    )
    assert app.state.assistant_settings.status()["default_model_id"] == "downloaded"
    assert client.get("/api/text/models/downloaded/removal").json()["profiles"] == 1

    assert remove(client, "downloaded").status_code == 200

    saved = app.state.store.get("profile", profile["id"])
    assert saved["model_id"] == "mine" and saved["max_tokens"] == 1024
    # A skill is granted per model: only the one already allowed for the new model is kept.
    assert saved["skill_ids"] == [shared["id"]]
    on_disk = json.loads((app.state.store.settings.data_dir / "profiles" / f"{profile['id']}.json").read_text())
    assert on_disk["model_id"] == "mine"
    assert profiles.apply(profile["id"], type("Request", (), {"chat_id": None})())["model_id"] == "mine"
    assert app.state.store.get("skill", shared["id"])["model_ids"] == ["mine"]
    assert app.state.store.get("skill", private["id"])["model_ids"] == []
    assert app.state.assistant_settings.status()["default_model_id"] is None


def test_agents_and_tasks_keep_their_choice_and_explain_what_is_missing(client, app):
    downloaded(app)
    app.state.store.put("agent", {"id": "agent", "name": "Helper", "model_id": "downloaded"})
    assert client.get("/api/text/models/downloaded/removal").json()["other_uses"] == 1
    assert remove(client, "downloaded").status_code == 200
    assert app.state.store.get("agent", "agent")["model_id"] == "downloaded"
    with pytest.raises(UserError, match="no longer installed"):
        app.state.text_engine.resolve("downloaded")


@pytest.mark.parametrize(
    "job, message",
    [
        ({"kind": "text", "payload": {"chat_id": "c", "model_id": "downloaded"}}, "busy with a reply"),
        (
            {"kind": "assistant", "payload": {"model_ref": {"kind": "local", "model_id": "downloaded"}}},
            "busy with a reply",
        ),
        (
            {
                "kind": "text-download",
                "payload": {
                    "request": {
                        "source": f"https://huggingface.co/{ITEM['repo']}/tree/{ITEM['revision']}",
                        "filename": ITEM["filename"],
                    }
                },
            },
            "still being downloaded",
        ),
    ],
)
def test_removal_waits_for_downloads_and_replies(client, app, job, message):
    model = downloaded(app)
    app.state.store.put("job", {"id": "job", "status": "running", "lane": "compute", **job})
    for response in (client.get("/api/text/models/downloaded/removal"), remove(client, "downloaded")):
        assert response.status_code == 400 and message in response.json()["detail"]
    assert Path(model["path"]).exists()
    app.state.store.put("job", {"id": "job", "status": "completed", "lane": "compute", **job})
    assert remove(client, "downloaded").status_code == 200


def test_an_unrelated_download_does_not_block_removal(client, app):
    downloaded(app)
    other = GALLERY[1]
    request = {
        "source": f"https://huggingface.co/{other['repo']}/tree/{other['revision']}",
        "filename": other["filename"],
    }
    app.state.store.put(
        "job", {"id": "job", "status": "running", "kind": "text-download", "payload": {"request": request}}
    )
    assert remove(client, "downloaded").status_code == 200


def test_removal_waits_for_storage_maintenance(client, app):
    model = downloaded(app)
    app.state.jobs.maintenance = True
    try:
        response = remove(client, "downloaded")
        with pytest.raises(UserError, match="storage maintenance"):
            app.state.chats.model_removal.remove("downloaded")
    finally:
        app.state.jobs.maintenance = False
    assert response.status_code == 409
    assert Path(model["path"]).exists()


def test_a_loaded_model_is_unloaded_first_and_a_busy_one_is_refused(client, app):
    model = downloaded(app)
    chats = app.state.chats
    state = {"loaded_id": "downloaded", "busy": True, "alive": True}
    chats.memory_status = lambda: dict(state)
    events = []

    def unload():
        # The file must still exist: Windows cannot delete a model that is open.
        events.append(Path(model["path"]).exists())
        state.update(loaded_id=None)

    chats.engine.unload = unload
    response = remove(client, "downloaded")
    assert response.status_code == 400 and "busy with a reply" in response.json()["detail"]
    assert events == [] and Path(model["path"]).exists()

    state["busy"] = False
    assert client.get("/api/text/models/downloaded/removal").json()["loaded"] is True
    assert remove(client, "downloaded").status_code == 200
    assert events == [True] and not Path(model["path"]).exists()


def test_files_that_cannot_be_deleted_keep_the_model_listed(client, app, monkeypatch):
    model = downloaded(app)
    chat = new_chat(client, "downloaded")

    def locked(self, missing_ok=False):
        raise PermissionError("in use")

    monkeypatch.setattr(Path, "unlink", locked)
    response = remove(client, "downloaded")
    monkeypatch.undo()
    assert response.status_code == 400 and "could not be removed" in response.json()["detail"]
    assert Path(model["path"]).exists()
    assert app.state.store.get("chat", chat["id"])["model_id"] == "downloaded"
    # Files already gone (for example deleted by hand) must not stop a later removal.
    Path(model["path"]).unlink()
    assert remove(client, "downloaded").status_code == 200


def test_a_new_download_does_not_replace_the_model_in_use(app):
    mine = downloaded(app, model_id="mine")
    app.state.chats.create(ChatCreate(model_id=mine["id"]))
    downloaded(app, GALLERY[1], model_id="newer")
    assert app.state.chats.preferred_model()["id"] == "mine"
    assert app.state.chats.preferred_model(exclude="mine")["id"] == "newer"
