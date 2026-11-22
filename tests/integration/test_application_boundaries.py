import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from servus.core.config import UserError
from servus.core.ports import FileDeletion
from servus.infrastructure.filesystem import atomic
from servus.infrastructure.persistence.store import Store
from servus.modules.chat.schemas import ChatCreate, ChatUpdate
from servus.modules.images.schemas import GenerateRequest
from servus.modules.projects.schemas import ProjectCreate


def test_profile_delete_replays_and_does_not_block_later_writes(client, app, settings):
    app.state.store.put("text_model", {"id": "fixture", "name": "Fixture", "path": "unused"})
    response = client.post("/api/text/profiles", json={"name": "Writer", "model_id": "fixture"})
    assert response.status_code == 201
    profile = response.json()
    path = settings.data_dir / "profiles" / f"{profile['id']}.json"
    assert path.exists()
    assert (
        client.post(f"/api/text/profiles/{profile['id']}/delete", json={"confirmation": "Writer"}).status_code
        == 200
    )
    assert not path.exists()
    app.state.store.persist("test", {"id": "after"}, settings.data_dir / "after.json")
    reopened = Store(settings)
    try:
        assert reopened.list("profile") == []
        assert reopened.get("test", "after")["id"] == "after"
    finally:
        reopened.close()


def test_invalid_profile_cleanup_scope_rolls_back_before_deleting(app, tmp_path):
    path = tmp_path / "keep.json"
    path.write_text("keep")
    with pytest.raises(UserError, match="profile cleanup"):
        app.state.store.persist_many(
            [("test", {"id": "bad"}, None)], delete_files=[FileDeletion(path, "profile")]
        )
    assert path.read_text() == "keep"
    assert app.state.store.list("test") == []
    app.state.store.flush_files()


def test_active_assistant_can_configure_next_reply_with_recoverable_mirror(app, settings, monkeypatch):
    store, chats = app.state.store, app.state.chats
    store.put("text_model", {"id": "fixture", "name": "Fixture", "path": "unused"})
    chat = chats.create(ChatCreate(model_id="fixture", assistant_enabled=True))
    store.put("job", {"id": "active", "status": "running"})
    chat["messages"] = [
        {"id": "reply", "role": "assistant", "content": "", "status": "running", "job_id": "active"}
    ]
    chats.persist(chat)
    with pytest.raises(UserError, match="Wait for the reply"):
        chats.update(chat["id"], ChatUpdate(temperature=0.2))
    mirror = Path(chat["folder"]) / "chat.json"
    original = atomic.write_json

    def fail_chat(path, value):
        if path == mirror:
            raise OSError("simulated mirror failure after commit")
        return original(path, value)

    monkeypatch.setattr(atomic, "write_json", fail_chat)
    with pytest.raises(OSError, match="mirror failure"):
        chats.configure_next_reply(chat["id"], {"temperature": 0.2})
    assert store.get("chat", chat["id"])["temperature"] == 0.2
    assert store.get("chat", chat["id"])["messages"][0]["status"] == "running"
    monkeypatch.setattr(atomic, "write_json", original)
    reopened = Store(settings)
    try:
        assert json.loads(mirror.read_text())["temperature"] == 0.2
    finally:
        reopened.close()


def test_http_assistant_and_retry_share_trained_lora_validation(client, app):
    project = app.state.projects.create(ProjectCreate(name="Policy fixture"))
    store = app.state.store
    store.put("model", {"id": "base", "name": "Base", "path": "unused", "kind": "model", "family": "sd"})
    store.put(
        "model",
        {
            "id": "lora",
            "name": "LoRA",
            "path": "unused",
            "kind": "lora",
            "family": "sd",
            "base_model_id": "another-base",
        },
    )
    request = GenerateRequest(model_id="base", lora_id="lora", prompt="fixture")
    response = client.post(f"/api/projects/{project['id']}/generate", json=request.model_dump())
    assert response.status_code == 400
    message = response.json()["detail"]
    with pytest.raises(UserError, match="base model it was trained on") as assistant_error:
        app.state.app_tools.generate(SimpleNamespace(project_id=project["id"], settings=request), {})
    with pytest.raises(UserError, match="base model it was trained on") as retry_error:
        app.state.jobs.retry_handlers["generate"](
            {"project_id": project["id"], "request": request.model_dump()}, None
        )
    assert message == str(assistant_error.value) == str(retry_error.value)
    assert store.list("job") == []
