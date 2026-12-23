import json
import sys
from pathlib import Path

import pytest

from servus.core.config import UserError
from servus.modules.extensions.schemas import Connection, Skill, ToolCall
from servus.modules.extensions.service import read_source


def model(app, name="text"):
    return app.state.store.put(
        "text_model", {"id": name, "name": name, "path": "fixture", "repo": "Qwen/Qwen3-4B"}
    )


def test_skill_import_disabled_readable_and_binding_isolated(client, app, tmp_path):
    model(app)
    model(app, "other")
    source = tmp_path / "SKILL.md"
    source.write_text(
        "---\nname: Clear helper\ndescription: Short answers\nlicense: MIT\n---\nUse two clear sentences.",
        encoding="utf-8",
    )
    imported = client.post("/api/extensions/import", json={"source": str(source), "kind": "skill"})
    assert imported.status_code == 200, imported.text
    skill = imported.json()
    assert skill["enabled"] is False and skill["model_ids"] == []
    assert Path(skill["path"]).read_text().startswith("---\nname:")
    body = {key: skill[key] for key in Skill.model_fields}
    body.update(enabled=True, model_ids=["text"])
    assert client.put("/api/extensions/skills/" + skill["id"], json=body).status_code == 200
    instructions, evidence = app.state.extensions.instructions("text")
    assert "Use two clear sentences." in instructions and evidence[0]["sha256"]
    assert app.state.extensions.instructions("other") == ("", [])
    body["model_ids"] = ["missing"]
    assert client.put("/api/extensions/skills/" + skill["id"], json=body).status_code == 400
    assert source.read_text().endswith("Use two clear sentences.")


def test_skill_is_captured_in_reply_snapshot_and_does_not_enable_tools(client, app):
    model(app)
    app.state.extensions.save_skill(
        Skill(name="Snapshot", content="Speak in short sentences.", enabled=True, model_ids=["text"])
    )
    chat = client.post("/api/text/chats", json={"model_id": "text", "assistant_enabled": False}).json()
    response = client.post("/api/text/chats/" + chat["id"] + "/messages", json={"content": "Hello"})
    assert response.status_code == 202
    result = response.json()
    message = result["messages"][-1]
    snapshot = json.loads((Path(chat["folder"]) / (message["id"] + ".request.json")).read_text())
    assert "Speak in short sentences." in snapshot["snapshot"]["system_prompt"]
    assert snapshot["snapshot"]["skills"][0]["name"] == "Snapshot"
    assert message["assistant_mode"] is False and message["skills"]


def test_skill_trial_uses_only_selected_instructions_and_starts_without_tools(client, app):
    model(app)
    selected = app.state.extensions.save_skill(
        Skill(name="Clear answers", content="Use short sentences.", enabled=True, model_ids=["text"])
    )
    app.state.extensions.save_skill(
        Skill(name="Other skill", content="Use a different style.", enabled=True, model_ids=["text"])
    )
    response = client.post("/api/text/chats", json={"model_id": "text", "skill_ids": [selected["id"]], "assistant_enabled": False})
    assert response.status_code == 201
    chat = response.json()
    assert chat["skill_ids"] == [selected["id"]]
    assert chat["assistant_enabled"] is False and chat["messages"] == []
    assert app.state.store.list("job") == []
    reply = client.post(f"/api/text/chats/{chat['id']}/messages", json={"content": "Explain a loop"}).json()
    message = reply["messages"][-1]
    saved = json.loads((Path(chat["folder"]) / (message["id"] + ".request.json")).read_text())
    assert "Use short sentences." in saved["snapshot"]["system_prompt"]
    assert "Use a different style." not in saved["snapshot"]["system_prompt"]
    assert [skill["id"] for skill in message["skills"]] == [selected["id"]]


@pytest.mark.parametrize("state", ["disabled", "unassigned", "missing"])
def test_invalid_trial_skill_does_not_create_a_chat(client, app, state):
    model(app)
    skill = app.state.extensions.save_skill(
        Skill(
            name="Not ready",
            content="Instructions",
            enabled=state != "disabled",
            model_ids=[] if state == "unassigned" else ["text"],
        )
    )
    before = list(app.state.chats.root.iterdir())
    response = client.post(
        "/api/text/chats",
        json={"model_id": "text", "skill_ids": ["missing" if state == "missing" else skill["id"]]},
    )
    assert response.status_code == 400
    assert "Enable the selected skills" in response.json()["detail"]
    assert app.state.store.list("chat") == [] and list(app.state.chats.root.iterdir()) == before


def test_imported_mcp_configuration_never_enables_or_executes(client, app, tmp_path):
    source = tmp_path / "mcp.json"
    source.write_text(
        json.dumps(
            {
                "name": "Imported",
                "url": "http://127.0.0.1:9000/mcp/",
                "enabled": True,
                "model_ids": ["unknown"],
                "allowed_tools": ["anything"],
            }
        )
    )
    app.state.extensions.client = lambda *args: pytest.fail("Import must not connect or launch")
    response = client.post("/api/extensions/import", json={"source": str(source), "kind": "mcp"})
    assert response.status_code == 200, response.text
    record = response.json()
    assert record["enabled"] is False and record["model_ids"] == [] and record["allowed_tools"] == []
    assert Path(record["path"]).is_file()
    with pytest.raises(UserError, match="HTTPS"):
        app.state.extensions.save_connection(Connection(name="Bad", url="http://example.com/mcp"))
    with pytest.raises(UserError):
        read_source("https://evil.example/skill", "skill")


def connection(app):
    model(app)
    service = app.state.extensions
    record = service.save_connection(Connection(name="Fixture", url="http://localhost:9000/mcp/"))
    service.client = lambda *args: [
        {
            "name": "echo",
            "inputSchema": {
                "type": "object",
                "properties": {"text": {"type": "string"}},
                "required": ["text"],
                "additionalProperties": False,
            },
        },
        {
            "name": "delete_item",
            "inputSchema": {"type": "object", "properties": {"id": {"type": "string"}}, "required": ["id"]},
        },
    ]
    record = service.discover(record["id"])
    body = {key: record[key] for key in Connection.model_fields}
    body.update(enabled=True, model_ids=["text"], allowed_tools=["echo", "delete_item"])
    return service.save_connection(Connection(**body), record["id"])


def test_external_tools_enforce_model_permissions_schema_and_human_deletion(client, app):
    service = app.state.extensions
    record = connection(app)
    calls = []
    service.client = lambda *args: calls.append(args) or {"content": [{"type": "text", "text": "done"}]}
    actor = {"source": "assistant", "chat_id": "test"}
    app.state.store.put("chat", {"id": "test", "model_id": "text", "assistant_enabled": True})
    request = ToolCall(connection_id=record["id"], tool="echo", arguments={"text": "Hello"})
    with pytest.raises(UserError, match="not enabled"):
        service.call("other", request, actor)
    with pytest.raises(UserError, match="schema"):
        service.call("text", request.model_copy(update={"arguments": {"text": 1}}), actor)
    assert calls == []
    assert service.call("text", request, actor)["content"][0]["text"] == "done"
    pending = service.call(
        "text", request.model_copy(update={"tool": "delete_item", "arguments": {"id": "one"}}), actor
    )
    assert pending["confirmation_required"] and len(calls) == 1
    route = "/api/extensions/approvals/" + pending["approval_id"] + "/confirm"
    assert client.post(route, json={"confirmation": "wrong"}).status_code == 400
    assert client.post(route, json={"confirmation": "delete_item"}).status_code == 200
    assert len(calls) == 2
    assert client.post(route, json={"confirmation": "delete_item"}).status_code == 400
    assert len(calls) == 2


def test_connection_changes_invalidate_old_deletion_requests(client, app):
    service = app.state.extensions
    record = connection(app)
    pending = service.call(
        "text", ToolCall(connection_id=record["id"], tool="delete_item", arguments={"id": "one"}), {}
    )
    record["url"] = "http://localhost:9999/mcp/"
    body = {key: record[key] for key in Connection.model_fields}
    body.update(allowed_tools=[], enabled=False)
    service.save_connection(Connection(**body), record["id"])
    service.client = lambda *args: pytest.fail("Changed server must not run an old approval")
    with pytest.raises(UserError, match="changed|no longer pending"):
        service.confirm(pending["approval_id"], "delete_item")


def test_real_stdio_mcp_client_discovery_and_call(app, tmp_path):
    # Actual subprocess and official SDK transport, no fake exchange or user configuration.
    fixture = tmp_path / "server.py"
    fixture.write_text(
        """
import anyio
from mcp import types
from mcp.server import Server
from mcp.server.stdio import stdio_server
async def listing(ctx, params):
    return types.ListToolsResult(tools=[types.Tool(name="echo", description="Echo the given text.", input_schema={"type":"object","properties":{"text":{"type":"string"}},"required":["text"]})])
async def calling(ctx, params):
    return types.CallToolResult(content=[types.TextContent(text=params.arguments["text"])])
server=Server("Fixture", on_list_tools=listing, on_call_tool=calling)
async def main():
    async with stdio_server() as streams:
        await server.run(*streams, server.create_initialization_options())
anyio.run(main)
""",
        encoding="utf-8",
    )
    from servus.modules.extensions.client import communicate

    record = Connection(
        name="Actual stdio", transport="stdio", command=sys.executable, args=[str(fixture)]
    ).model_dump()
    tools = communicate(record)
    assert tools[0]["name"] == "echo"
    result = communicate(record, "echo", {"text": "Local MCP works"})
    assert result["content"][0]["text"] == "Local MCP works"


def test_github_import_pins_commit_and_rejects_oversized_files(monkeypatch):
    import httpx

    from servus.modules.extensions import service

    revision = "a" * 40
    seen = []
    oversized = False

    def handler(request):
        seen.append(str(request.url))
        if request.url.host == "api.github.com":
            return httpx.Response(200, json={"sha": revision})
        return httpx.Response(200, content=b"x" * 65537 if oversized else b"# Helpful instructions")

    original = httpx.Client
    monkeypatch.setattr(
        service.httpx, "Client", lambda **kw: original(transport=httpx.MockTransport(handler), **kw)
    )
    content, origin = read_source("https://github.com/example/skills/blob/main/guide/SKILL.md", "skill")
    assert content == "# Helpful instructions" and origin["revision"] == revision
    assert seen[-1] == "https://raw.githubusercontent.com/example/skills/" + revision + "/guide/SKILL.md"
    oversized = True
    with pytest.raises(UserError, match="64 KiB"):
        read_source("https://github.com/example/skills", "skill")


def test_external_schema_refs_and_destructive_annotations(app):
    service = app.state.extensions
    record = connection(app)
    calls = []
    service.client = lambda *args: calls.append(args) or {}
    record["tools"][0]["inputSchema"] = {"$ref": "https://example.com/schema.json"}
    app.state.store.put("mcp_connection", record)
    request = ToolCall(connection_id=record["id"], tool="echo", arguments={})
    with pytest.raises(UserError, match="External JSON schema"):
        service.call("text", request, {})
    record["tools"][0]["inputSchema"] = {"type": "object"}
    record["tools"][0]["annotations"] = {"destructiveHint": True}
    app.state.store.put("mcp_connection", record)
    assert service.call("text", request, {})["confirmation_required"]
    assert calls == []


def test_starter_setup_uses_hardware_choice_and_binds_guide(client, app, monkeypatch):
    from servus.modules.insights.hardware import guidance

    profile = guidance(8, 0, 4)
    monkeypatch.setattr(app.state.extensions.hardware, "profile", lambda: profile)
    app.state.store.put("text_model", {"id": "big", "name": "Big", "repo": "bartowski/mlabonne_Qwen3-4B-abliterated-GGUF"})
    app.state.store.put("text_model", {"id": "small", "name": "Small", "repo": "bartowski/mlabonne_Qwen3-0.6B-abliterated-GGUF"})
    status = client.get("/api/assistant").json()
    assert status["default_model_id"] == "small" and status["recommended_context"] == 4096
    setup = client.post("/api/assistant/setup").json()
    assert setup["installed"] and setup["model"]["id"] == "small"
    guide = next(row for row in app.state.store.list("skill") if row["id"] == "servus-guide")
    assert guide["model_ids"] == ["small"]
    # The untouched guide is looked up when needed instead of slowing down every message.
    assert app.state.extensions.instructions("small") == ("", [])
    assert app.state.extensions.instructions("big") == ("", [])
    chat = client.post("/api/text/chats", json={}).json()
    assert chat["model_id"] == "small" and chat["context_window"] == 4096
    # A new chat can act straight away; the person can switch that off per chat.
    assert chat["assistant_enabled"] is True
