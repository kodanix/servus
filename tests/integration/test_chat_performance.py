import json

import pytest

from servus.core.config import UserError
from servus.modules.assistant.discovery import CORE, ToolDiscovery
from servus.modules.assistant.runner import compact_schema


def test_tool_discovery_reduces_schema_overhead_and_cannot_expand_permissions(app):
    catalog = [
        {
            "name": tool.name,
            "description": tool.description,
            "arguments": compact_schema(tool.schema.model_json_schema()),
            "mutates": tool.mutates,
        }
        for tool in app.state.chats.assistant.tools.tools.values()
    ]
    discovery = ToolDiscovery(catalog, "Hello")
    # Discovery itself plus the few tools people ask for first, in any language.
    assert [item["name"] for item in discovery.catalog()] == ["discover_tools", *CORE]
    assert len(discovery.instructions()) < len(json.dumps(catalog)) * 0.4
    result = discovery.discover({"names": ["list_projects"]})
    assert result["tools"][0]["name"] == "list_projects"
    assert any(item["name"] == "list_projects" for item in discovery.catalog())
    restricted = ToolDiscovery([catalog[0]])
    with pytest.raises(UserError):
        restricted.discover({"names": ["definitely_unavailable"]})
    for tool in catalog:
        discovery.discover({"names": [tool["name"]]})
        assert len(discovery.catalog()) <= 9


def test_summary_index_search_pagination_and_atomic_rollback(client, app, monkeypatch):
    store = app.state.store
    ids = []
    for index in range(7):
        chat = client.post("/api/text/chats", json={"title": f"Árvíztűrő notes {index}", "assistant_enabled": False}).json()
        ids.append(chat["id"])
    # A list/search never opens full chat records.
    original = store.get
    monkeypatch.setattr(
        store,
        "get",
        lambda kind, key: (
            (_ for _ in ()).throw(AssertionError("read chat body")) if kind == "chat" else original(kind, key)
        ),
    )
    seen, cursor = [], None
    while True:
        response = client.get(
            "/api/text/chats/page",
            params={"limit": 2, "q": "arvizturo", **({"cursor": cursor} if cursor else {})},
        )
        assert response.status_code == 200
        page = response.json()
        assert page["total"] == 7
        assert all("messages" not in item for item in page["items"])
        seen += [item["id"] for item in page["items"]]
        cursor = page["next_cursor"]
        if not cursor:
            break
    assert len(seen) == 7 and set(seen) == set(ids)
    monkeypatch.setattr(store, "get", original)
    version = store.changes.version
    with pytest.raises(RuntimeError):
        with store.transaction():
            chat = store.get("chat", ids[0])
            chat["title"] = "Should never appear"
            store.put("chat", chat)
            raise RuntimeError("rollback")
    assert store.changes.version == version
    assert client.get("/api/text/chats/page", params={"q": "never"}).json()["total"] == 0
    client.patch(f"/api/text/chats/{ids[0]}", json={"title": "Renamed", "archived": True})
    assert client.get("/api/text/chats/page", params={"archived": True, "q": "Renamed"}).json()["total"] == 1
    assert store.changes.wait(version, 0)["records"] == [("chat", ids[0])]
    store.remove_records([("chat", ids[0])])
    assert client.get("/api/text/chats/page", params={"archived": True, "q": "Renamed"}).json()["total"] == 0


def test_message_delta_sends_only_changed_messages_and_handles_cache_eviction(client, app):
    chat = client.post("/api/text/chats", json={"assistant_enabled": False}).json()
    chat["messages"] = [
        {
            "id": "one",
            "role": "user",
            "status": "completed",
            "content": "Keep me",
            "created_at": chat["created_at"],
        },
        {
            "id": "two",
            "role": "assistant",
            "status": "completed",
            "content": "First",
            "created_at": chat["created_at"],
        },
    ]
    app.state.chats.persist(chat)
    path = f"/api/text/chats/{chat['id']}/updates"
    first = client.get(path).json()
    assert len(first["messages"]) == 2
    assert client.get(path, params={"revision": first["revision"]}).json()["messages"] == []
    chat["messages"][1]["content"] = "Changed"
    app.state.chats.persist(chat)
    update = client.get(path, params={"revision": first["revision"]}).json()
    assert [message["id"] for message in update["messages"]] == ["two"]
    assert update["order"] == ["one", "two"]
    # Revisions are durable: a new reader can resume without a full-body resnapshot.
    from servus.infrastructure.persistence.chat_messages import ChatMessages
    app.state.chats.updates = ChatMessages(app.state.store)
    assert client.get(path, params={"revision": update["revision"]}).json()["messages"] == []
    assert len(client.get(path, params={"revision": "expired:1"}).json()["messages"]) == 2


def test_stream_patch_avoids_loading_history_and_keeps_portable_record(client, app, monkeypatch):
    chat = client.post("/api/text/chats", json={"assistant_enabled": False}).json()
    chat["messages"] = [{"id": "one", "role": "assistant", "content": "Before", "status": "running", "created_at": chat["created_at"]}]
    app.state.chats.persist(chat)
    revision = app.state.chats.updates.snapshot(chat["id"])["revision"]
    original = app.state.store.get
    def get(kind, key):
        assert kind != "chat", "incremental patch must not read the full chat"
        return original(kind, key)
    monkeypatch.setattr(app.state.store, "get", get)
    app.state.chats.patch_message(chat["id"], "one", content="After", status="completed")
    result = app.state.chats.updates.snapshot(chat["id"], revision)
    assert result["messages"][0]["content"] == "After"
    from pathlib import Path
    saved = json.loads((Path(chat["folder"]) / "chat.json").read_text(encoding="utf-8"))
    assert saved["messages"][0]["content"] == "After"
    assert original("chat", chat["id"])["messages"] == saved["messages"]


def test_only_outer_commits_publish_and_lagging_subscribers_resnapshot(app):
    feed = app.state.store.changes
    version = feed.version
    with app.state.store.transaction():
        app.state.store.put("fixture", {"id": "a"})
        with app.state.store.transaction():
            app.state.store.put("fixture", {"id": "b"})
        assert feed.version == version
    assert feed.version == version + 1
    assert feed.wait(version, 0)["records"] == [("fixture", "a"), ("fixture", "b")]
    for i in range(1030):
        feed.publish([("fixture", str(i))])
    assert feed.wait(version, 0)["reset"]
