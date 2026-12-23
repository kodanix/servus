import json
import threading
import time
from pathlib import Path

import pytest

from servus.core.config import UserError
from servus.modules.assistant.session import announces, better_tool, forgotten_step, spoken_call
from servus.modules.assistant.tools import size_display
from servus.modules.images.repository import ImageRepository


def text_model(app):
    return app.state.store.put(
        "text_model",
        {"id": "agent-model", "name": "Agent fixture", "path": "unused", "repo": "Qwen/Qwen3-4B"},
    )


def create_chat(client, app, enabled=False):
    model = text_model(app)
    result = client.post("/api/text/chats", json={"model_id": model["id"], "assistant_enabled": enabled})
    assert result.status_code == 201
    return result.json()


def finish(client, chat_id):
    deadline = time.monotonic() + 8
    while time.monotonic() < deadline:
        chat = client.get(f"/api/text/chats/{chat_id}").json()
        if chat["messages"][-1]["status"] not in {"queued", "running"}:
            return chat
        time.sleep(0.03)
    raise AssertionError("Assistant did not finish")


class Decisions:
    """A model that answers with prepared turns: a tool call, an answer, or raw text."""

    def __init__(self, *choices):
        self.choices = list(choices)
        self.messages, self.tools = [], []

    def converse(self, model, messages, tools, context, on_update):
        self.messages.append(messages)
        self.tools.append([tool["function"]["name"] for tool in tools])
        choice = self.choices.pop(0)
        if isinstance(choice, str):
            return {"content": choice}
        if "answer" in choice:
            on_update(choice["answer"], {})
            return {"content": choice["answer"]}
        call = {"id": "", "name": choice["tool"], "arguments": json.dumps(choice["arguments"])}
        return {"content": "", "tool_calls": [call]}


def test_default_budget_can_finish_work_beyond_the_old_twelve_step_limit(client, app, monkeypatch):
    # This checks the action budget, independently of cold CUDA imports and driver latency.
    monkeypatch.setattr(app.state.app_tools, "workspace", lambda: {"device": "Fixture CPU"})
    chat = create_chat(client, app, True)
    assert chat["assistant_max_steps"] == 32
    engine = Decisions(
        *[{"tool": "workspace_info", "arguments": {}} for _ in range(14)],
        {"answer": "Finished all requested checks."},
    )
    app.state.chats.assistant.engine = engine
    client.post(f"/api/text/chats/{chat['id']}/messages", json={"content": "Check the workspace"})
    result = finish(client, chat["id"])["messages"][-1]
    assert result["status"] == "completed" and result["finish_reason"] == "stop"
    assert len(result["actions"]) == 14
    # The instructions never change between steps, so the engine reads them only once.
    assert len({json.dumps(messages[0]) for messages in engine.messages}) == 1
    assert len({json.dumps(tools) for tools in engine.tools}) == 1


@pytest.mark.parametrize(
    "final",
    [
        {"answer": "Created one project; more work remains."},
        {"tool": "create_project", "arguments": {"name": "Must not run"}},
        "invalid",
    ],
)
def test_last_decision_summarizes_without_dispatching_an_extra_mutation(client, app, final):
    chat = create_chat(client, app, True)
    url = f"/api/text/chats/{chat['id']}"
    assert client.patch(url, json={"assistant_max_steps": 1, "assistant_max_seconds": 120}).status_code == 200
    engine = Decisions({"tool": "create_project", "arguments": {"name": "Saved result"}}, final)
    app.state.chats.assistant.engine = engine
    client.post(url + "/messages", json={"content": "Create two projects"})
    result = finish(client, chat["id"])["messages"][-1]
    assert result["status"] == "completed" and result["finish_reason"] == "step_limit"
    assert result["step_limit"] == 1 and result["content"]
    assert len(app.state.store.list("project")) == 1 and len(result["actions"]) == 1
    assert engine.tools[-1] == [] and "step limit" in engine.messages[-1][-1]["content"]
    job = app.state.store.get("job", result["job_id"])
    assert job["payload"]["settings"]["assistant_max_steps"] == 1
    assert (
        json.loads((Path(finish(client, chat["id"])["folder"]) / "chat.json").read_text())["messages"][-1][
            "finish_reason"
        ]
        == "step_limit"
    )


@pytest.mark.parametrize(
    ("request_text", "wrong"),
    [
        ("Készíts egy projektet, ami egy text to image generátor", "create_presentation"),
        ("make a project that is a text to image generator", "create_image"),
        ("find a picture model on the internet, download it and make a project", "web_search"),
    ],
)
def test_a_wrong_first_tool_for_a_project_is_corrected_without_running_it(client, app, request_text, wrong):
    arguments = {
        "create_presentation": {"name": "x", "slides": [{"title": "a", "points": ["b"]}]},
        "create_image": {"prompt": "a text to image generator"},
        "web_search": {"query": "picture model"},
    }[wrong]
    engine = Decisions(
        {"tool": wrong, "arguments": arguments},
        {"tool": "make_project", "arguments": {"kind": "general", "name": "Notes"}},
        {"answer": "Done: [Open project](https://example.com/x)."},
    )
    chat = create_chat(client, app, True)
    app.state.chats.assistant.engine = engine
    client.post(f"/api/text/chats/{chat['id']}/messages", json={"content": request_text})
    result = finish(client, chat["id"])["messages"][-1]
    assert [action["tool"] for action in result["actions"]] == ["make_project"]
    assert result["content"] == "Done: Open project."
    assert "make_project" in engine.messages[1][-1]["content"] and not app.state.store.list("file")


def test_a_promise_after_the_first_half_is_not_the_end():
    known = {"make_project", "create_presentation", "create_spreadsheet", "download_model"}
    download = [{"tool": "download_model", "status": "completed"}]
    wish = "find a picture model, download it and make a project with it"
    assert "make_project" in forgotten_step(wish, download, known)
    assert not forgotten_step(wish, [*download, {"tool": "make_project", "status": "completed"}], known)
    # A finished file ends the work, also when the request happens to mention a project.
    slides = [{"tool": "create_presentation", "status": "completed"}]
    assert not forgotten_step("Make a presentation about our project", slides, known)
    assert "create_presentation" in forgotten_step("Make a presentation about our project", [], known)
    assert not forgotten_step("Download a small model", download, known)


def test_ordinary_requests_keep_the_tool_the_model_chose():
    known = {"make_project", "create_presentation", "web_search", "create_image"}
    assert not better_tool("Make a presentation about our project", "create_presentation", {}, known)
    assert not better_tool("What is the best AI model?", "web_search", {"query": "best AI model"}, known)
    assert not better_tool("Paint a red fox", "create_image", {"prompt": "fox"}, known)


def test_assistant_limits_are_user_owned_validated_and_copied(client, app):
    chat = create_chat(client, app, True)
    url = f"/api/text/chats/{chat['id']}"
    assert (
        client.patch(url, json={"assistant_max_steps": 128, "assistant_max_seconds": 7200}).status_code == 200
    )
    assert client.patch(url, json={"assistant_max_steps": 129}).status_code == 422
    assert client.patch(url, json={"assistant_max_seconds": 0}).status_code == 422
    copy = app.state.chats.duplicate(chat["id"])
    assert copy["assistant_max_steps"] == 128 and copy["assistant_max_seconds"] == 7200
    with pytest.raises(UserError):
        app.state.app_tools.invoke(
            "configure_this_chat",
            {"assistant_max_steps": 128},
            {"source": "assistant", "chat_id": chat["id"]},
        )


def test_context_accounting_survives_child_job_and_chat_reload(client, app):
    class MeasuredDecision:
        def converse(self, model, messages, tools, context, on_update):
            context.update(
                5,
                "Choosing",
                assistant_context={
                    "input_tokens": 7048,
                    "original_input_tokens": 86732,
                    "context_window": 16384,
                    "reserved_output_tokens": 1536,
                    "omitted_turns": 1,
                    "compacted_tool_results": 1,
                    "context_sources": [],
                },
            )
            return {"content": "Budget fits."}

    chat = create_chat(client, app, True)
    app.state.chats.assistant.engine = MeasuredDecision()
    client.post(f"/api/text/chats/{chat['id']}/messages", json={"content": "Check memory"})
    done = finish(client, chat["id"])
    reply = done["messages"][-1]
    assert reply["status"] == "completed"
    assert reply["assistant_context"]["input_tokens"] == 7048
    assert reply["assistant_context"]["omitted_turns"] == 1
    saved = json.loads((Path(done["folder"]) / "chat.json").read_text())
    assert saved["messages"][-1]["assistant_context"] == reply["assistant_context"]


def test_chat_tools_can_be_off_and_are_revoked_explicitly(client, app):
    chat = create_chat(client, app)
    assert chat["assistant_enabled"] is False
    with pytest.raises(UserError, match="off"):
        app.state.app_tools.invoke(
            "create_project", {"name": "Not allowed"}, {"source": "assistant", "chat_id": chat["id"]}
        )
    assert app.state.store.list("project") == []
    assert client.get("/api/assistant").json()["mcp_enabled"] is False
    assert "token_hash" not in client.get("/api/assistant").text


def test_storage_sizes_have_unambiguous_units():
    assert size_display(55_563_006_216) == "55.56 GB (51.75 GiB)"
    assert size_display(None) == "Unknown"
    assert size_display(0) == "0.00 GB (0.00 GiB)"


def test_assistant_executes_validated_actions_and_records_history(client, app):
    chat = create_chat(client, app, True)
    engine = Decisions(
        {"tool": "create_project", "arguments": {"name": "My agent project"}},
        {"answer": "Created the project."},
    )
    app.state.chats.assistant.engine = engine
    assert (
        client.post(
            f"/api/text/chats/{chat['id']}/messages", json={"content": "Create my project"}
        ).status_code
        == 202
    )
    done = finish(client, chat["id"])
    reply = done["messages"][-1]
    assert reply["status"] == "completed" and reply["actions"][0]["status"] == "completed"
    assert app.state.store.list("project")[0]["name"] == "My agent project"
    assert app.state.store.list("tool_event")[0]["status"] == "completed"
    parent = app.state.store.get("job", reply["job_id"])
    children = [j for j in app.state.store.list("job") if j.get("parent_job_id") == parent["id"]]
    assert len(children) == 3 and all(j["status"] == "completed" for j in children)
    assert sum(j["kind"] == "tool-call" for j in children) == 1
    assert (
        json.loads((Path(done["folder"]) / "chat.json").read_text())["messages"][-1]["actions"]
        == reply["actions"]
    )


@pytest.mark.parametrize("local", [True, False])
def test_enabling_assistant_removes_only_old_factory_capability_claim(client, app, local):
    from servus.modules.chat.prompts import DEFAULT_INSTRUCTIONS, LEGACY_DEFAULTS

    chat = create_chat(client, app)
    legacy = next(prompt for prompt in LEGACY_DEFAULTS if ("running locally" in prompt) == local)
    client.patch(f"/api/text/chats/{chat['id']}", json={"system_prompt": legacy})
    client.patch(f"/api/text/chats/{chat['id']}", json={"assistant_enabled": True})
    engine = Decisions({"tool": "workspace_info", "arguments": {}}, {"answer": "Checked."})
    app.state.chats.assistant.engine = engine
    client.post(f"/api/text/chats/{chat['id']}/messages", json={"content": "Inspect this app"})
    result = finish(client, chat["id"])
    assert result["messages"][-1]["actions"][0]["status"] == "completed"
    assert result["system_prompt"] == legacy  # Reading old instructions never rewrites user data.
    prompt = engine.messages[0][0]["content"]
    # Factory instructions add nothing; only what the person wrote is sent along.
    assert "You are Servus" in prompt and DEFAULT_INSTRUCTIONS not in prompt
    assert "You have no web access or tools" not in prompt


def test_assistant_receives_bound_workspace_id(client, app):
    from servus.modules.sandboxes.schemas import CreateWorkspace

    chat = create_chat(client, app, True)
    project = client.post("/api/projects", json={"name": "Workspace binding"}).json()
    workspace = app.state.sandboxes.create(CreateWorkspace(project_id=project["id"], assistant_enabled=True))
    response = client.patch(f"/api/text/chats/{chat['id']}", json={"workspace_id": workspace["id"]})
    assert response.status_code == 200
    engine = Decisions({"answer": "Ready."})
    app.state.chats.assistant.engine = engine
    client.post(f"/api/text/chats/{chat['id']}/messages", json={"content": "Which workspace is selected?"})
    result = finish(client, chat["id"])
    assert result["messages"][-1]["status"] == "completed"
    assert "workspace_run" in engine.tools[0]
    assert f"A code workspace is connected: {workspace['id']}" in engine.messages[0][0]["content"]


def test_assistant_waits_for_import_job_without_deadlocking_gpu_worker(client, app, monkeypatch):
    chat = create_chat(client, app, True)

    def imported(request, context):
        return app.state.store.put(
            "model",
            {
                "id": "imported",
                "name": "Imported model",
                "path": "fixture",
                "kind": "model",
                "family": "sdxl",
            },
        )

    monkeypatch.setattr(app.state.library, "import_hub", imported)
    app.state.chats.assistant.engine = Decisions(
        {"tool": "import_model", "arguments": {"source": "owner/repo"}}, {"answer": "Imported successfully."}
    )
    client.post(f"/api/text/chats/{chat['id']}/messages", json={"content": "Import the model"})
    done = finish(client, chat["id"])["messages"][-1]
    assert done["status"] == "completed"
    assert done["actions"][0]["result"]["job"]["result"]["id"] == "imported"
    assert done["actions"][0]["job_id"]


def test_switching_off_stops_parent_and_child_without_later_actions(client, app):
    chat = create_chat(client, app, True)
    started = threading.Event()

    class Slow:
        def converse(self, model, messages, tools, context, on_update):
            started.set()
            while not context.cancel.wait(0.01):
                pass
            context.check()

    app.state.chats.assistant.engine = Slow()
    client.post(f"/api/text/chats/{chat['id']}/messages", json={"content": "Create things"})
    assert started.wait(3)
    response = client.patch(f"/api/text/chats/{chat['id']}", json={"assistant_enabled": False})
    assert response.status_code == 200
    result = finish(client, chat["id"])
    assert not result["assistant_enabled"] and result["messages"][-1]["status"] == "cancelled"
    assert app.state.store.list("project") == []


def test_tool_schema_validation_idempotency_and_audit(client, app):
    chat = create_chat(client, app, True)
    actor = {"source": "assistant", "chat_id": chat["id"]}
    bus = app.state.app_tools
    with pytest.raises(UserError, match="Invalid tool"):
        bus.invoke("create_project", {"name": "Bad", "shell": "remove files"}, actor)
    one = bus.invoke("create_project", {"name": "One", "request_id": "same"}, actor)
    two = bus.invoke("create_project", {"name": "One", "request_id": "same"}, actor)
    assert one == two and len(app.state.store.list("project")) == 1
    with pytest.raises(UserError, match="different"):
        bus.invoke("create_project", {"name": "Two", "request_id": "same"}, actor)
    with pytest.raises(UserError, match="Unknown"):
        bus.invoke("confirm_project_deletion", {}, actor)
    with pytest.raises(UserError, match="Invalid tool"):
        bus.invoke("configure_project", {"project_id": one["id"], "settings": {"shell": "unsafe"}}, actor)


def test_assistant_creates_audio_template_without_starting_execution(client, app):
    chat = create_chat(client, app, True)
    actor = {"source": "assistant", "chat_id": chat["id"]}
    arguments = {
        "name": "Interview",
        "template_id": "speech-to-text",
        "brief": "Meeting notes",
        "request_id": "audio-template",
    }
    project = app.state.app_tools.invoke("create_project", arguments, actor)
    assert project["template_id"] == "speech-to-text"
    assert project["brief"] == "Meeting notes"
    assert (Path(project["folder"]) / "outputs" / "transcripts").is_dir()
    assert app.state.app_tools.invoke("create_project", arguments, actor) == project
    assert len(app.state.store.list("project")) == 1
    assert app.state.store.list("job") == []


def test_deletion_is_only_pending_until_typed_human_confirmation(client, app):
    chat = create_chat(client, app, True)
    project = client.post("/api/projects", json={"name": "Delete only after confirmation"}).json()
    app.state.chats.assistant.engine = Decisions(
        {"tool": "request_project_deletion", "arguments": {"project_id": project["id"]}}
    )
    client.post(f"/api/text/chats/{chat['id']}/messages", json={"content": "Delete this project"})
    result = finish(client, chat["id"])["messages"][-1]
    assert result["status"] == "completed" and Path(project["folder"]).exists()
    approval = client.get("/api/assistant/approvals").json()[0]
    assert approval["status"] == "pending"
    route = f"/api/assistant/approvals/{approval['id']}/confirm"
    assert client.post(route, json={"confirmation": "wrong"}).status_code == 400
    deadline = time.monotonic() + 2
    while (
        any(j["status"] in {"queued", "running"} for j in app.state.store.list("job"))
        and time.monotonic() < deadline
    ):
        time.sleep(0.01)
    assert client.post(route, json={"confirmation": project["name"]}).status_code == 200
    assert not Path(project["folder"]).exists()
    assert client.post(route, json={"confirmation": project["name"]}).status_code == 400


def test_assistant_creates_previewed_visual_workflow_without_running(client, app, tmp_path):
    chat = create_chat(client, app, True)
    actor = {"source": "assistant", "chat_id": chat["id"]}
    project = client.post("/api/projects", json={"name": "Workflow project"}).json()
    weights = tmp_path / "model"
    weights.mkdir()
    app.state.store.put(
        "model", {"id": "image-base", "name": "Base", "path": str(weights), "kind": "model", "family": "sdxl"}
    )
    result = app.state.app_tools.invoke(
        "create_image_workflow",
        {
            "name": "Best quality flow",
            "project_id": project["id"],
            "model_id": "image-base",
            "prompts": ["A lake", "A mountain"],
            "quality": "best",
            "favorite": True,
        },
        actor,
    )
    workflow = result["workflow"]
    assert len(workflow["nodes"]) == 3 and len(workflow["edges"]) == 2
    assert workflow["nodes"][1]["config"]["quality"] == "best"
    assert app.state.store.list("job") == [] and ImageRepository(app.state.store).list(project["id"]) == []


def test_invalid_decisions_retry_without_executing_and_private_chats_stay_out(client, app):
    secret = create_chat(client, app)
    secret["messages"] = [
        {"role": "user", "status": "completed", "content": "SECRET-DO-NOT-INCLUDE"},
        {"role": "assistant", "status": "completed", "content": "Okay"},
    ]
    app.state.chats.persist(secret)
    chat = create_chat(client, app, True)
    engine = Decisions(
        "",
        {"tool": "create_project", "arguments": {"name": "Valid", "unknown": True}},
        {"answer": "Could not create it."},
        {"answer": "It did not work: the name was refused."},
    )
    app.state.chats.assistant.engine = engine
    client.post(f"/api/text/chats/{chat['id']}/messages", json={"content": "Try an action"})
    result = finish(client, chat["id"])["messages"][-1]
    # A bad reply and a bad argument are told to the model, which may try again or answer.
    assert result["status"] == "completed" and result["actions"][0]["status"] == "failed"
    assert "takes exactly these arguments: name (required)" in result["actions"][0]["error"]
    assert app.state.store.list("project") == []
    assert "SECRET-DO-NOT-INCLUDE" not in json.dumps(engine.messages)


def test_a_tool_call_written_as_plain_text_still_runs(client, app):
    known = {"list_library"}
    call = '{"name": "list_library", "arguments": {"kind": "projects"}}'
    for text in (call, f"```json\n{call}\n```", f"<tool_call>\n{call}\n</tool_call>"):
        assert spoken_call(text, known)["name"] == "list_library"
    for text in (
        "Hello",
        "{}",
        "[]",
        '{"name": "other", "arguments": {}}',
        '{"name": "list_library"}',
        "{bad",
    ):
        assert spoken_call(text, known) is None
    # Copied from how an earlier step looked, between two sentences.
    copied = call.replace('"name"', '"tool"')
    assert spoken_call(f"Let me look.\n```\n{copied}\n```\nDone {{soon}}", known)["name"] == "list_library"
    chat = create_chat(client, app, True)
    app.state.chats.assistant.engine = Decisions(call, {"answer": "You have none."})
    client.post(f"/api/text/chats/{chat['id']}/messages", json={"content": "Which projects do I have?"})
    result = finish(client, chat["id"])["messages"][-1]
    assert result["content"] == "You have none." and result["actions"][0]["result"] == {"projects": []}


def test_a_run_of_failures_ends_with_an_honest_answer_instead_of_an_error(client, app):
    chat = create_chat(client, app, True)
    engine = Decisions(
        *[{"tool": "read_file", "arguments": {"name": f"missing-{n}.xlsx"}} for n in range(5)],
        {"answer": "I could not find that file."},
    )
    app.state.chats.assistant.engine = engine
    client.post(f"/api/text/chats/{chat['id']}/messages", json={"content": "Read my table"})
    result = finish(client, chat["id"])["messages"][-1]
    assert result["status"] == "completed" and result["content"] == "I could not find that file."
    assert [action["status"] for action in result["actions"]] == ["failed"] * 5


def test_follow_ups_see_what_was_made_before(client, app):
    chat = create_chat(client, app, True)
    engine = Decisions(
        {
            "tool": "create_spreadsheet",
            "arguments": {
                "name": "Budget",
                "columns": ["What", "Cost"],
                "rows": [["Rent", 500], ["Food", 300]],
            },
        },
        {"answer": "Made it."},
        {"tool": "edit_spreadsheet", "arguments": {"name": "budget", "cells": {"Food": 350}}},
        {"answer": "Changed."},
    )
    app.state.chats.assistant.engine = engine
    url = f"/api/text/chats/{chat['id']}/messages"
    client.post(url, json={"content": "Make my budget"})
    first = finish(client, chat["id"])["messages"][-1]
    assert first["actions"][0]["result"]["file"]["name"] == "Budget.xlsx"
    client.post(url, json={"content": "Food is 350"})
    second = finish(client, chat["id"])["messages"][-1]
    assert second["actions"][0]["result"]["now"][0]["rows"][2] == ["Food", "350"]
    earlier = engine.messages[2]
    assert [message["role"] for message in earlier] == [
        "system",
        "user",
        "assistant",
        "tool",
        "assistant",
        "user",
    ]
    assert "Budget.xlsx" in earlier[3]["content"]


def mcp(client, token, method, params=None, extra=None):
    return client.post(
        "/mcp/",
        headers={
            "Authorization": "Bearer " + token,
            "Accept": "application/json, text/event-stream",
            "MCP-Protocol-Version": "2025-06-18",
            **(extra or {}),
        },
        json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}},
    )


def test_mcp_real_wire_auth_discovery_tools_resources_prompts_and_rotation(client, app):
    assert mcp(client, "bad", "tools/list").status_code == 403
    token = client.post("/api/assistant/mcp/token").json()["token"]
    assert client.put("/api/assistant/mcp", json={"enabled": True}).status_code == 200
    assert mcp(client, "bad", "tools/list").status_code == 401
    assert mcp(client, token, "tools/list", extra={"Origin": "https://evil.example"}).status_code == 403
    response = mcp(
        client,
        token,
        "initialize",
        {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "test", "version": "1"}},
    )
    assert response.status_code == 200, response.text
    response = mcp(client, token, "tools/list")
    assert response.status_code == 200, response.text
    tools = response.json()["result"]["tools"]
    names = {tool["name"] for tool in tools}
    assert {"web_search", "web_read", "download_file", "create_project"} <= names
    assert names <= set(app.state.app_tools.tools)
    assert not {"workspace_run", "browser_action", "read_screenshot"} & names
    assert "inputSchema" in tools[0]
    assert not any(
        t["name"] in {"delete_project", "confirm_project_deletion", "execute_shell"} for t in tools
    )
    result = mcp(
        client,
        token,
        "tools/call",
        {"name": "create_project", "arguments": {"name": "MCP project", "request_id": "retry"}},
    ).json()["result"]
    assert result["structuredContent"]["name"] == "MCP project" and not result.get("isError", False)
    duplicate = mcp(
        client,
        token,
        "tools/call",
        {"name": "create_project", "arguments": {"name": "MCP project", "request_id": "retry"}},
    ).json()["result"]
    assert duplicate["structuredContent"] == result["structuredContent"]
    bad = mcp(client, token, "tools/call", {"name": "create_project", "arguments": {"bad": True}}).json()[
        "result"
    ]
    assert bad["isError"] is True
    resources = mcp(client, token, "resources/list").json()["result"]["resources"]
    assert len(resources) == 3
    assert (
        "Servus"
        in mcp(client, token, "resources/read", {"uri": "servus://guide"}).json()["result"]["contents"][0][
            "text"
        ]
    )
    assert mcp(client, token, "prompts/list").json()["result"]["prompts"][0]["name"] == "image_workflow"
    assert mcp(
        client, token, "prompts/get", {"name": "image_workflow", "arguments": {"goal": "A landscape"}}
    ).json()["result"]["messages"]
    assert token not in client.get("/api/assistant").text
    assert token not in json.dumps(app.state.store.list("tool_event"))
    client.post("/api/assistant/mcp/token")
    assert mcp(client, token, "tools/list").status_code == 401
    client.put("/api/assistant/mcp", json={"enabled": False})
    assert mcp(client, token, "tools/list").status_code == 403


def test_a_model_that_only_claims_the_work_is_reminded_once(client, app):
    chat = create_chat(client, app, True)
    engine = Decisions(
        {"answer": "I will remember that."},
        {"tool": "remember", "arguments": {"fact": "The user is called Sam"}},
        {"answer": "Noted, Sam."},
    )
    app.state.chats.assistant.engine = engine
    client.post(f"/api/text/chats/{chat['id']}/messages", json={"content": "Remember that my name is Sam"})
    result = finish(client, chat["id"])["messages"][-1]
    assert result["content"] == "Noted, Sam." and result["actions"][0]["status"] == "completed"
    assert "remember tool" in engine.messages[1][-1]["content"]


def test_a_model_that_only_announces_work_is_sent_to_do_it(client, app):
    chat = create_chat(client, app, True)
    engine = Decisions(
        {"answer": "Sure! Let me check your projects."},
        {"answer": "I'll look at the list now. One moment."},
        {"tool": "list_library", "arguments": {"kind": "projects"}},
        {"answer": "You have none yet. Let me know if you want one."},
    )
    app.state.chats.assistant.engine = engine
    client.post(f"/api/text/chats/{chat['id']}/messages", json={"content": "What do I have here?"})
    result = finish(client, chat["id"])["messages"][-1]
    assert result["content"].startswith("You have none yet.") and not engine.choices
    assert [action["tool"] for action in result["actions"]] == ["list_library"]


def test_a_model_that_keeps_promising_ends_with_an_honest_account(client, app):
    chat = create_chat(client, app, True)
    engine = Decisions(
        {"tool": "calculate", "arguments": {"expression": "import os"}},
        *[{"answer": "The tool failed. Let me adjust and try again."}] * 4,
        {"answer": "It did not work: that is not a calculation."},
    )
    app.state.chats.assistant.engine = engine
    client.post(f"/api/text/chats/{chat['id']}/messages", json={"content": "Work this out"})
    result = finish(client, chat["id"])["messages"][-1]
    assert result["content"] == "It did not work: that is not a calculation." and not engine.choices


@pytest.mark.parametrize(
    "text",
    [
        "Let me try again.",
        "The model is FLUX, not SDXL. Let me adjust and try again.",
        "I'll download the model now.",
        "Now I will create the picture.",
        "Please wait.",
        "Megpróbálom újra.",
    ],
)
def test_announcements_are_recognised(text):
    assert announces(text)


@pytest.mark.parametrize(
    "text",
    [
        "Your picture is ready.",
        "Let me know if you want another one.",
        "I will always be honest with you.",
        "Kész, a kép elkészült.",
        "A cat sleeps most of the day. It likes warm places.",
    ],
)
def test_ordinary_answers_are_not_announcements(text):
    assert not announces(text)


def test_a_model_that_gives_up_after_a_failure_is_reminded_once(client, app):
    chat = create_chat(client, app, True)
    engine = Decisions(
        {"tool": "calculate", "arguments": {"expression": "import os"}},
        {"answer": "I will try again, please wait."},
        {"answer": "I could not calculate that."},
    )
    app.state.chats.assistant.engine = engine
    client.post(f"/api/text/chats/{chat['id']}/messages", json={"content": "Work this out"})
    result = finish(client, chat["id"])["messages"][-1]
    assert result["content"] == "I could not calculate that." and not engine.choices
