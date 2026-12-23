import json
import time
import zipfile
from pathlib import Path

import pytest

from servus.core.config import OutcomeUnknown, Settings, UserError
from servus.infrastructure.persistence.store import Store
from servus.modules.assistant.agents import AgentDefinition
from servus.modules.providers.schemas import CreateConnection


def wait(store, job):
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        result = store.get("job", job["id"])
        if result["status"] in {"completed", "failed", "cancelled", "outcome_unknown"}:
            return result
        time.sleep(0.02)
    raise AssertionError("Job did not finish")


def workspace(client):
    project = client.post("/api/projects", json={"name": "Owned project"}).json()
    result = client.post("/api/sandboxes", json={"project_id": project["id"], "assistant_enabled": True})
    assert result.status_code == 201, result.text
    return result.json()


def test_workspace_tools_require_exact_chat_binding_and_revocation(client, app):
    first, second = workspace(client), workspace(client)
    chat = client.post(
        "/api/text/chats", json={"assistant_enabled": True, "workspace_id": first["id"]}
    ).json()
    actor = {"source": "assistant", "chat_id": chat["id"]}
    tools = app.state.app_tools
    assert (
        tools.invoke("workspace_files", {"workspace_id": first["id"]}, actor)["workspace_id"] == first["id"]
    )
    with pytest.raises(UserError, match="Choose this workspace"):
        tools.invoke(
            "workspace_write_file",
            {"workspace_id": second["id"], "path": "other.txt", "content": "NO"},
            actor,
        )
    with pytest.raises(UserError, match="incoming MCP"):
        tools.invoke("workspace_files", {"workspace_id": first["id"]}, {"source": "mcp"})
    assert client.patch(f"/api/sandboxes/{first['id']}", json={"assistant_enabled": False}).status_code == 200
    with pytest.raises(UserError, match="off"):
        tools.invoke("workspace_files", {"workspace_id": first["id"]}, actor)
    assert not app.state.sandboxes.get(second["id"])["files"]


def test_uncertain_mutation_is_not_replayed(client, app, monkeypatch):
    chat = client.post("/api/text/chats", json={"assistant_enabled": True}).json()
    tools = app.state.app_tools
    actor = {"source": "assistant", "chat_id": chat["id"]}
    calls = []

    def uncertain(request, actor):
        calls.append(request.name)
        raise OSError("connection lost after dispatch")

    monkeypatch.setattr(tools.tools["create_project"], "handler", uncertain)
    args = {"name": "Once", "request_id": "stable-action"}
    with pytest.raises(UserError):
        tools.invoke("create_project", args, actor)
    with pytest.raises(OutcomeUnknown):
        tools.invoke("create_project", args, actor)
    assert calls == ["Once"]


def test_imported_agent_has_no_execution_grants(client, app):
    skill = app.state.workflow_packages.definition_installer(
        "skill", {"name": "Plain skill", "content": "Use simple words."}
    )
    assert skill["content"] == "Use simple words." and not skill["enabled"]
    imported = app.state.workflow_packages.definition_installer(
        "agent",
        {
            "name": "Portable agent",
            "content": {
                "instructions": "Help write code",
                "enabled": True,
                "tools": ["workspace_run"],
                "mcp_tools": ["external:run"],
                "workspace_id": "old",
            },
        },
    )
    assert imported["instructions"] == "Help write code"
    assert not imported["enabled"] and not imported["tools"] and not imported["mcp_tools"]
    assert imported["workspace_id"] is None
    with pytest.raises(UserError, match="Enable and configure"):
        app.state.agents.validate({"agent_id": imported["id"]})
    assert client.delete("/api/agents/" + imported["id"]).status_code == 422


def test_backup_strips_credentials_and_restore_rebinds_workspace(client, app, tmp_path):
    sandbox = workspace(client)
    client.put(f"/api/sandboxes/{sandbox['id']}/file", json={"path": "hello.py", "content": "print('saved')"})
    json_source = '{"custom":  12, "spaces": "kept"}\n'
    client.put(f"/api/sandboxes/{sandbox['id']}/file", json={"path": "data.json", "content": json_source})
    provider = app.state.providers.create(
        CreateConnection(
            name="Private connection", api_key="sentinel-private-provider-key", storage="session"
        )
    )
    private = app.state.store.get("provider_connection", provider["id"])
    agent = app.state.agents.save(
        AgentDefinition(name="Restored agent", workspace_id=sandbox["id"], tools=["workspace_run"])
    )
    chat = client.post(
        "/api/text/chats", json={"assistant_enabled": True, "workspace_id": sandbox["id"]}
    ).json()
    backup = wait(app.state.store, app.state.workspace_files.backup(str(tmp_path)))
    assert backup["status"] == "completed", backup
    with zipfile.ZipFile(backup["result"]["path"]) as archive:
        raw = archive.read("manifest.json").decode()
        assert "sentinel-private-provider-key" not in raw
        assert private["credential_ref"] not in raw
        assert private["credential_namespace"] not in raw
        assert "provider_identity" not in raw and "sandbox-owner" not in raw
    target = tmp_path / "restored"
    restored_job = wait(
        app.state.store, app.state.workspace_files.restore(backup["result"]["path"], str(target))
    )
    assert restored_job["status"] == "completed", restored_job
    store = Store(Settings(data_dir=target / "data", projects_dir=target / "projects"))
    try:
        restored = store.get("sandbox", sandbox["id"])
        assert restored["owner_id"] != sandbox["owner_id"]
        assert restored["owner_id"] == store.get("settings", "sandbox-owner")["owner_id"]
        assert restored["assistant_enabled"] is False and restored["image_digest"] is None
        assert json.loads((Path(restored["folder"]) / "workspace.json").read_text()) == restored
        assert not store.get("provider_connection", provider["id"])["enabled"]
        assert "credential_ref" not in store.get("provider_connection", provider["id"])
        assert not store.get("agent", agent["id"])["tools"]
        assert store.get("chat", chat["id"])["workspace_id"] is None
        assert list(Path(restored["folder"]).rglob("hello.py"))
        from servus.modules.sandboxes.service import Sandboxes

        service = Sandboxes(store, app.state.jobs)
        assert service.read_file(restored["id"], "data.json")["content"] == json_source
    finally:
        store.close()


def test_validation_errors_do_not_echo_provider_key(client):
    sentinel = "never-return-this-secret"
    response = client.post("/api/providers", json={"name": "Test", "api_key": sentinel, "unknown": sentinel})
    assert response.status_code == 422
    assert sentinel not in response.text


@pytest.mark.parametrize("step_limit", [1, 32])
def test_saved_agent_runs_through_shared_authorized_tool_loop(client, app, step_limit):
    sandbox = workspace(client)
    model = {"id": "agent-fixture", "name": "Fixture", "path": "fixture"}
    app.state.store.put("text_model", model)

    class Engine:
        def resolve(self, *args):
            return model

        def converse(self, model, messages, tools, context, on_update):
            if len(messages) == 2:
                arguments = {
                    "workspace_id": sandbox["id"],
                    "path": "answer.txt",
                    "content": "Written by authorized agent",
                }
                return {
                    "tool_calls": [
                        {"id": "1", "name": "workspace_write_file", "arguments": json.dumps(arguments)}
                    ]
                }
            assert bool(tools) == (step_limit > 1)
            return {"content": "Saved answer.txt"}

    app.state.agents.engine = Engine()
    agent = app.state.agents.save(
        AgentDefinition(
            name="File writer",
            model_id=model["id"],
            workspace_id=sandbox["id"],
            tools=["workspace_write_file"],
            enabled=True,
            max_steps=step_limit,
        )
    )
    job = app.state.jobs.submit(
        "agent",
        "Fixture agent",
        lambda c: app.state.agents.run({"agent_id": agent["id"]}, "Write the answer", c),
        lane="assistant",
    )
    result = wait(app.state.store, job)
    assert result["status"] == ("failed" if step_limit == 1 else "completed"), result
    assert (
        app.state.sandboxes.read_file(sandbox["id"], "answer.txt")["content"] == "Written by authorized agent"
    )
    run = next(r for r in app.state.store.list("agent_run") if r["agent_id"] == agent["id"])
    assert run["status"] == result["status"] and run["actions"][0]["status"] == "completed"
    assert (Path(run["folder"]) / "result.md").read_text() == "Saved answer.txt"
    if step_limit == 1:
        assert run["finish_reason"] == "step_limit"
        assert "summary and completed results are saved" in result["message"]
    assert Path(run["folder"]).is_relative_to(
        Path(app.state.store.get("project", sandbox["project_id"])["folder"])
    )
    app.state.agents.set_enabled(agent["id"], False)
    with pytest.raises(UserError, match="not enabled"):
        app.state.app_tools.invoke(
            "workspace_write_file",
            {"workspace_id": sandbox["id"], "path": "revoked.txt", "content": "NO"},
            {
                "source": "agent",
                "agent_id": agent["id"],
                "agent_run_id": run["id"],
                "project_id": sandbox["project_id"],
            },
        )
