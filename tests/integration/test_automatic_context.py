import json

from servus.core.model_execution import allocation_options


def test_chat_context_controls_and_rename_persist(client, app, tmp_path):
    folder = tmp_path / "model"
    folder.mkdir()
    (folder / "config.json").write_text(json.dumps({"max_position_embeddings": 32768}))
    app.state.store.put("text_model", {"id": "context-fixture", "name": "Fixture", "path": str(folder)})
    chat = client.post("/api/text/chats", json={"model_id": "context-fixture", "assistant_enabled": False}).json()
    assert chat["auto_compact"] and chat["context_mode"] == "auto"
    url = f"/api/text/chats/{chat['id']}"
    changes = {
        "title": "Renamed notebook",
        "auto_compact": False,
        "context_mode": "manual",
        "context_window": 16384,
        "context_limit": 24576,
        "memory_reserve_mb": 2048,
        "context_preference": "speed",
        "context_target": 131072,
    }
    assert client.patch(url, json=changes).status_code == 200
    saved = client.get(url).json()
    assert all(saved[key] == value for key, value in changes.items())
    assert client.patch(url, json={"context_window": 33000}).status_code == 400
    assert (
        client.patch(url, json={"context_mode": "auto", "context_limit": None}).json()["context_limit"]
        is None
    )
    assert app.state.store.get("chat", chat["id"])["title"] == changes["title"]


def test_loaded_context_preview_reuses_allocation_without_counting_weights_twice(client, app):
    options = {"context_mode": "auto", "memory_reserve_mb": 1024, "context_limit": 16384}
    plan = {
        "context_window": 16384,
        "model_limit": 131072,
        "method": "llama.cpp-dry-allocation",
        "allocation": allocation_options(options),
    }
    app.state.chats.memory_status = lambda: {"loaded_id": "already-loaded", "context_plan": plan}
    response = client.post("/api/text/context/preview", json={"model_id": "already-loaded", **options})
    assert response.status_code == 200
    assert response.json()["status"] == "loaded"
    assert response.json()["context_window"] == 16384


def test_assistant_configuration_shares_manual_auto_and_compaction_policy(client, app, tmp_path):
    (tmp_path / "config.json").write_text(json.dumps({"max_position_embeddings": 32768}))
    app.state.store.put("text_model", {"id": "tool-fixture", "name": "Fixture", "path": str(tmp_path)})
    chat = client.post(
        "/api/text/chats", json={"model_id": "tool-fixture", "assistant_enabled": True, "context_limit": 8192}
    ).json()
    actor = {"source": "assistant", "chat_id": chat["id"]}
    tools = app.state.app_tools
    tools.invoke("configure_this_chat", {"context_window": 16384}, actor)
    assert app.state.chats.get(chat["id"])["context_mode"] == "manual"
    tools.invoke(
        "configure_this_chat",
        {"context_mode": "auto", "context_limit": None, "auto_compact": False, "memory_reserve_mb": 2048},
        actor,
    )
    saved = app.state.chats.get(chat["id"])
    assert saved["context_mode"] == "auto" and saved["context_limit"] is None
    assert not saved["auto_compact"] and saved["memory_reserve_mb"] == 2048


def test_changed_auto_preview_explains_resident_model_instead_of_double_counting(client, app):
    app.state.store.put("text_model", {"id": "resident", "name": "Fixture", "path": "unused"})
    app.state.chats.memory_status = lambda: {"loaded_id": "resident", "context_plan": {"allocation": {}}}
    response = client.post(
        "/api/text/context/preview", json={"model_id": "resident", "context_target": 131072}
    )
    assert response.status_code == 400 and "Unload it" in response.json()["detail"]
