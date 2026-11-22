import json
from pathlib import Path

import pytest

from servus.core.config import UserError
from servus.modules.automation.schemas import Workflow


def graph():
    return Workflow(
        name="Private automation",
        dedicated_environment=True,
        nodes=[{"id": "input", "kind": "prompts", "config": {"prompts": ["hello"]}}],
    )


def test_workflows_get_distinct_durable_environments_and_idempotent_saves(app):
    service = app.state.automations
    first, second = service.save(graph()), service.save(graph())
    assert first["environment_binding"] != second["environment_binding"]
    saved = service.save(service.definition(first), first["id"])
    assert saved["environment_binding"] == first["environment_binding"]
    assert len(app.state.store.list("sandbox")) == 2
    assert len(app.state.store.list("project")) == 2
    info = service.environments.describe(first)
    assert Path(info["folder"]).is_dir()
    assert info["capabilities"]["python_node_cpu"]
    assert not info["capabilities"]["email_connector"]
    with pytest.raises(UserError, match="owns a private"):
        service.save(
            service.definition(first).model_copy(update={"dedicated_environment": False}), first["id"]
        )


def test_foreign_workspace_and_project_are_rejected(app):
    service = app.state.automations
    first, second = service.save(graph()), service.save(graph())
    node = {
        "id": "code",
        "kind": "workspace",
        "config": {"workspace_id": second["environment_binding"]["workspace_id"]},
    }
    definition = service.definition(first).model_dump()
    definition["nodes"].append(node)
    with pytest.raises(UserError, match="private workspace"):
        service.save(Workflow(**definition), first["id"])
    assert len(app.state.store.list("sandbox")) == 2
    node["config"] = {"project_id": second["environment_binding"]["project_id"]}
    with pytest.raises(UserError, match="bound to its project"):
        service.save(Workflow(**definition), first["id"])


def test_export_drops_local_environment_identities_and_import_allocates_fresh(app, client):
    service = app.state.automations
    definition = graph().model_dump()
    definition["nodes"].append({"id": "save", "kind": "save_text", "config": {}})
    definition["edges"] = [{"id": "edge", "source": "input", "target": "save"}]
    record = service.save(Workflow(**definition))
    portable = json.loads(app.state.workflow_packages.export(service.definition(record).model_dump()))
    assert not portable["bindings_required"]
    for identity in record["environment_binding"].values():
        assert identity not in json.dumps(portable)
    raw = client.get(f"/api/automations/{record['id']}/export").json()
    imported = client.post("/api/automations", json=raw)
    assert imported.status_code == 201
    assert imported.json()["environment_binding"] != record["environment_binding"]


def test_chat_can_bind_workflow_workspace_but_mcp_cannot(app, client):
    record = app.state.automations.save(graph())
    chat = client.post("/api/text/chats", json={"assistant_enabled": True}).json()
    tools = app.state.app_tools
    result = tools.invoke(
        "open_workflow_workspace",
        {"workflow_id": record["id"]},
        {"source": "assistant", "chat_id": chat["id"]},
    )
    assert app.state.chats.get(chat["id"])["workspace_id"] == result["workspace_id"]
    with pytest.raises(UserError, match="in-app chat"):
        tools.invoke("open_workflow_workspace", {"workflow_id": record["id"]}, {"source": "mcp"})
