import json
from pathlib import Path
from threading import Event, Thread

import pytest

from servus.core.config import UserError
from servus.modules.extensions.guide import GUIDE, GUIDE_DESCRIPTION, PREVIOUS_GUIDE
from servus.modules.extensions.schemas import Connection, Skill, ToolCall
from servus.modules.extensions.service import Extensions


def text_model(app):
    return app.state.store.put("text_model", {"id": "fixture", "name": "Fixture", "path": "outside"})


def configured(app):
    text_model(app)
    service = app.state.extensions
    record = service.save_connection(Connection(name="Research tools", url="http://localhost:9000/mcp/"))
    service.client = lambda *args: [
        {"name": "echo", "inputSchema": {"type": "object"}},
        {"name": "delete_item", "inputSchema": {"type": "object"}},
    ]
    record = service.discover(record["id"])
    body = {k: v for k, v in record.items() if k in Connection.model_fields}
    body.update(
        enabled=True,
        model_ids=["fixture"],
        allowed_tools=["echo", "delete_item"],
        group="Research",
        tags=["notes"],
    )
    return service.save_connection(Connection(**body), record["id"])


def test_skill_organization_switch_and_readable_roundtrip(client, app, tmp_path):
    text_model(app)
    response = client.post(
        "/api/extensions/skills",
        json={
            "name": "Writer",
            "content": "# Writing\nExplain clearly.",
            "enabled": True,
            "model_ids": ["fixture"],
            "group": " Writing ",
            "tags": ["drafts", " Drafts ", "plain"],
        },
    )
    assert response.status_code == 200
    record = response.json()
    assert record["group"] == "Writing" and record["tags"] == ["drafts", "plain"]
    route = "/api/extensions/skills/" + record["id"]
    for enabled in (False, True):
        result = client.patch(route + "/enabled", json={"enabled": enabled}).json()
        assert result["enabled"] is enabled and result["model_ids"] == ["fixture"]
        assert result["group"] == "Writing" and result["content"] == record["content"]
        assert bool(app.state.extensions.instructions("fixture")[0]) is enabled
        binding = json.loads((Path(record["path"]).parent / "binding.json").read_text())
        assert binding["enabled"] is enabled
    exported = client.get(route + "/document").json()
    assert exported["filename"] == "SKILL.md" and "group: Writing" in exported["content"]
    path = tmp_path / "SKILL.md"
    path.write_text(exported["content"], encoding="utf-8")
    imported = client.post("/api/extensions/import", json={"kind": "skill", "source": str(path)}).json()
    assert imported["group"] == "Writing" and imported["tags"] == ["drafts", "plain"]
    assert imported["enabled"] is False and imported["model_ids"] == []


def test_delete_skill_confirms_exact_name_removes_owned_files_and_keeps_sources(client, app, tmp_path):
    original = tmp_path / "original.md"
    original.write_text("# Keep this source", encoding="utf-8")
    record = client.post("/api/extensions/import", json={"kind": "skill", "source": str(original)}).json()
    folder = Path(record["path"]).parent
    extra = folder / "my-notes.txt"
    extra.write_text("Additional user file")
    route = "/api/extensions/skills/" + record["id"]
    preview = client.get(route + "/deletion").json()
    assert set(preview["paths"]) == {str(folder / "SKILL.md"), str(folder / "binding.json")}
    assert client.request("DELETE", route, json={"confirmation": "wrong"}).status_code == 400
    assert Path(record["path"]).exists()
    response = client.request("DELETE", route, json={"confirmation": record["name"]})
    assert response.status_code == 200, response.text
    assert not Path(record["path"]).exists() and not (folder / "binding.json").exists()
    assert original.read_text() == "# Keep this source" and extra.read_text() == "Additional user file"
    assert all(s["id"] != record["id"] for s in client.get("/api/extensions").json()["skills"])
    assert client.put(route, json={"name": "stale", "content": "old editor"}).status_code == 400


def test_delete_bundled_guide_stays_deleted_until_explicit_starter_setup(client, app):
    route = "/api/extensions/skills/servus-guide"
    assert client.request("DELETE", route, json={"confirmation": "Servus guide"}).status_code == 200
    restored_service = Extensions(app.state.store, app.state.hardware)
    assert not any(s["id"] == "servus-guide" for s in app.state.store.list("skill"))
    text_model(app)
    restored_service.starter_skill("fixture")
    assert restored_service.instructions("fixture")[1][0]["name"] == "Servus guide"


@pytest.mark.parametrize("enabled", [True, False])
def test_original_bundled_guide_upgrades_without_changing_user_bindings(app, enabled):
    store = app.state.store
    old = store.get("skill", "servus-guide")
    old.update(
        content=PREVIOUS_GUIDE,
        description="Understand your hardware, models and workspace.",
        enabled=enabled,
        model_ids=["provider-not-loaded-yet", "removed-model"],
        group="My collection",
        tags=["personal"],
    )
    store.put("skill", old)
    service = Extensions(store, app.state.hardware)
    updated = store.get("skill", "servus-guide")
    assert updated["content"] == GUIDE and updated["description"] == GUIDE_DESCRIPTION
    for field in ("name", "enabled", "model_ids", "group", "tags", "source", "license"):
        assert updated[field] == old[field]
    assert GUIDE in Path(updated["path"]).read_text(encoding="utf-8")
    binding = json.loads((Path(updated["path"]).parent / "binding.json").read_text())
    assert binding["model_ids"] == old["model_ids"] and binding["enabled"] is enabled
    service.ensure_guide()
    assert store.get("skill", "servus-guide") == updated


@pytest.mark.parametrize(
    "custom_content, source",
    [
        ("# My own guide\nKeep my instructions.", "Bundled with Servus"),
        (PREVIOUS_GUIDE, "Imported from my own file"),
    ],
)
def test_guide_upgrade_preserves_custom_instructions_and_external_sources(app, custom_content, source):
    old = app.state.store.get("skill", "servus-guide")
    old.update(content=custom_content, source=source, description="My description")
    app.state.store.put("skill", old)
    Extensions(app.state.store, app.state.hardware)
    assert app.state.store.get("skill", "servus-guide") == old


def test_disable_connection_revokes_pending_actions_and_delete_keeps_server(client, app, tmp_path):
    record = configured(app)
    service = app.state.extensions
    request = ToolCall(connection_id=record["id"], tool="delete_item")
    pending = service.call("fixture", request, {})
    route = "/api/extensions/connections/" + record["id"]
    assert client.patch(route + "/enabled", json={"enabled": False}).status_code == 200
    assert service.available("fixture") == []
    assert client.patch(route + "/enabled", json={"enabled": True}).status_code == 200
    assert {t["name"] for t in service.available("fixture")} == {"echo", "delete_item"}
    with pytest.raises(UserError, match="no longer pending"):
        service.confirm(pending["approval_id"], "delete_item")
    exported = client.get(route + "/document").json()
    portable = json.loads(exported["content"])
    assert portable["group"] == "Research" and portable["enabled"] is False
    assert portable["model_ids"] == [] and portable["allowed_tools"] == []
    server = tmp_path / "server.py"
    server.write_text("# independently installed")
    pending = service.call("fixture", request, {})
    app.state.store.put(
        "extension_event", {"id": "history", "connection_id": record["id"], "status": "completed"}
    )
    assert client.request("DELETE", route, json={"confirmation": record["name"]}).status_code == 200
    assert not Path(record["path"]).exists()
    assert server.read_text() == "# independently installed"
    assert app.state.store.get("extension_event", "history")["status"] == "completed"
    assert app.state.store.get("extension_approval", pending["approval_id"])["status"] == "revoked"
    assert service.available("fixture") == []


def test_inflight_discovery_blocks_deletion_and_retains_disable(client, app):
    record = configured(app)
    entered, finish = Event(), Event()
    errors = []

    def transport(*args):
        entered.set()
        assert finish.wait(5)
        return record["tools"]

    service = app.state.extensions
    service.client = transport

    def discover():
        try:
            service.discover(record["id"])
        except Exception as exc:
            errors.append(exc)

    thread = Thread(target=discover)
    thread.start()
    try:
        assert entered.wait(2)
        route = "/api/extensions/connections/" + record["id"]
        blocked = client.request("DELETE", route, json={"confirmation": record["name"]})
        assert blocked.status_code == 400 and "Wait" in blocked.json()["detail"]
        assert client.patch(route + "/enabled", json={"enabled": False}).status_code == 200
    finally:
        finish.set()
        thread.join(5)
    assert not thread.is_alive() and not errors
    assert app.state.store.get("mcp_connection", record["id"])["enabled"] is False
    assert json.loads(Path(record["path"]).read_text())["enabled"] is False
    assert client.request("DELETE", route, json={"confirmation": record["name"]}).status_code == 200


def test_redirected_paths_are_never_removed(client, app, tmp_path):
    service = app.state.extensions
    record = service.save_skill(Skill(name="Safe", content="Instructions"))
    external = tmp_path / "keep.md"
    external.write_text("Do not delete")
    altered = {**record, "path": str(external)}
    app.state.store.put("skill", altered)
    route = "/api/extensions/skills/" + record["id"]
    assert client.request("DELETE", route, json={"confirmation": "Safe"}).status_code == 400
    assert external.read_text() == "Do not delete"
    assert Path(record["path"]).exists()
    app.state.store.put("skill", record)
    app.state.store.put("model", {"id": "protected", "name": "Protected", "path": record["path"]})
    assert client.request("DELETE", route, json={"confirmation": "Safe"}).status_code == 400
    assert Path(record["path"]).exists()
