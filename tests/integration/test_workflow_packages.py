"""Real catalogues and scheduler; no network, weights, provider charges or containers."""

import copy
import hashlib
import json
import threading
import time

import pytest
from fastapi.testclient import TestClient

from servus.app.factory import create_app
from servus.core.config import OutcomeUnknown, Settings, UserError
from servus.modules.automation.graph import compile_graph
from servus.modules.automation.packages.format import decode_package, encode_bundle
from servus.modules.automation.packages.schemas import ImportOptions
from servus.modules.automation.schemas import Workflow

REVISION = "a" * 40


def wait_job(app, job_id):
    until = time.monotonic() + 8
    while time.monotonic() < until:
        job = app.state.jobs.outcome(job_id)
        if job["status"] not in {"queued", "running"}:
            return job
        time.sleep(0.01)
    raise AssertionError("Test job did not finish")


def model(app, tmp_path, identity, *, revision=REVISION):
    folder = tmp_path / identity
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "weights.safetensors").write_bytes(b"test weights")
    return app.state.store.put(
        "text_model",
        {
            "id": identity,
            "name": "Test writer",
            "path": str(folder),
            "repo": "test/writer",
            "revision": revision,
            "family": "qwen2",
            "format": "safetensors",
            "size_bytes": 12,
        },
    )


def graph(model_id="", project_id=""):
    nodes = [
        {"id": "p", "kind": "prompts", "config": {"prompts": ["Write one sentence."]}},
        {"id": "t", "kind": "text", "config": {"model_id": model_id}},
    ]
    if project_id:
        nodes.append({"id": "s", "kind": "save_text", "config": {"project_id": project_id}})
    return Workflow(
        name="Shared writing",
        nodes=nodes,
        edges=[
            {"id": str(i), "source": nodes[i]["id"], "target": nodes[i + 1]["id"]}
            for i in range(len(nodes) - 1)
        ],
    )


def recipe(app, tmp_path):
    model(app, tmp_path, "source-model")
    return json.loads(app.state.workflow_packages.export(graph("source-model").model_dump()))


def prepare(app, preview, bindings=None, downloads=False):
    result = app.state.workflow_packages.prepare(
        preview["id"], ImportOptions(bindings=bindings or {}, download_missing=downloads)
    )
    job = wait_job(app, result["job_id"])
    return app.state.workflow_packages.preview(preview["id"]), job


def test_export_a_import_b_uses_local_bindings_and_never_runs(app, client, tmp_path):
    model(app, tmp_path, "private-model-id")
    project = client.post("/api/projects", json={"name": "Private source project"}).json()
    source = graph("private-model-id", project["id"])
    package = app.state.workflow_packages.export(source.model_dump())
    assert b"private-model-id" not in package and project["id"].encode() not in package
    assert str(tmp_path).encode() not in package
    assert REVISION.encode() in package

    class Engine:
        def __init__(self, store):
            pass

        def unload(self):
            pass

    recipient = create_app(
        Settings(
            data_dir=tmp_path / "b-data", projects_dir=tmp_path / "b-projects", web_dir=tmp_path / "web"
        ),
        engine_factory=Engine,
    )
    with TestClient(recipient, headers={"X-Servus-Client": "1"}) as other:
        target = other.post("/api/projects", json={"name": "Recipient project"}).json()
        model(recipient, tmp_path, "recipient-model")
        preview = recipient.state.workflow_packages.preview_bytes(package)
        assert preview["requirements"][0]["state"] == "available"
        result, job = prepare(recipient, preview, {preview["bindings"][0]["id"]: target["id"]})
        assert job["status"] == "completed" and result["status"] == "ready"
        saved = recipient.state.store.get("workflow", result["workflow_id"])
        assert saved["nodes"][1]["config"]["model_id"] == "recipient-model"
        assert saved["nodes"][2]["config"]["project_id"] == target["id"]
        assert recipient.state.store.list("automation_run") == []
        reexport = recipient.state.workflow_packages.export(
            recipient.state.automations.definition(saved).model_dump(), workflow_id=saved["id"]
        )
        assert json.loads(reexport) == json.loads(package)


def test_prepare_download_is_pinned_and_resumes_shared_model_without_redownloading(app, client, tmp_path):
    value = recipe(app, tmp_path)
    app.state.store.remove_records([("text_model", "source-model")])
    calls = []

    class Imports:
        def start(self, request, *, kind):
            calls.append((request.source, kind))
            return app.state.jobs.submit(
                "fake-download",
                "Download",
                lambda context: model(app, tmp_path, "downloaded"),
                lane="download",
            )

    app.state.workflow_packages.model_imports = Imports()
    # Keep setup pending for a project, while a completed library dependency survives.
    value["bindings_required"] = {"destination": {"type": "project"}}
    preview = app.state.workflow_packages.preview_bytes(json.dumps(value).encode())
    result, job = prepare(app, preview, downloads=True)
    assert job["status"] == "completed" and result["status"] == "needs_setup"
    assert calls == [(f"https://huggingface.co/test/writer/tree/{REVISION}", "text")]
    project = client.post("/api/projects", json={"name": "Later"}).json()
    result, job = prepare(app, preview, {"destination": project["id"]}, downloads=True)
    assert result["status"] == "ready" and len(calls) == 1
    assert app.state.store.get("text_model", "downloaded")


def test_wrong_revision_binding_and_mutated_lock_are_rejected(app, client, tmp_path):
    value = recipe(app, tmp_path)
    model(app, tmp_path, "wrong", revision="b" * 40)
    preview = app.state.workflow_packages.preview_bytes(json.dumps(value).encode())
    with pytest.raises(UserError, match="locked requirement"):
        prepare(app, preview, {value["dependencies"][0]["id"]: "wrong"})
    assert not app.state.store.list("workflow")
    value["dependencies"][0]["source"]["revision"] = "c" * 40
    with pytest.raises(UserError, match="lock"):
        app.state.workflow_packages.preview_bytes(json.dumps(value).encode())


def test_verified_file_inventory_blocks_changed_weights(app, client, tmp_path):
    value = recipe(app, tmp_path)
    value["dependencies"][0]["files"] = [{"name": "weights.safetensors", "bytes": 12, "sha256": "0" * 64}]
    value["lock"]["dependencies"] = copy.deepcopy(value["dependencies"])
    preview = app.state.workflow_packages.preview_bytes(json.dumps(value).encode())
    result, job = prepare(app, preview)
    assert job["status"] == "failed" and "integrity" in result["message"]
    assert app.state.store.list("text_model")


def test_bundle_assets_and_inert_definitions_preserve_source(app, client, tmp_path):
    value = recipe(app, tmp_path)
    code = b"print('shared sample')\n"
    value["lock"]["files"] = [
        {"name": "files/sample.py", "bytes": len(code), "sha256": hashlib.sha256(code).hexdigest()}
    ]
    value["definitions"] = [
        {
            "id": "mcp-example",
            "kind": "mcp",
            "name": "Example MCP",
            "content": {"transport": "stdio", "command": "python", "args": ["sample.py"]},
        }
    ]
    archive = encode_bundle(value, {"files/sample.py": code})
    preview = app.state.workflow_packages.preview_bytes(archive, "sample.servusflow")
    result, job = prepare(app, preview)
    assert result["status"] == "ready" and job["status"] == "completed"
    assert app.state.store.list("package_definition")[0]["enabled"] is False
    assert not app.state.store.list("mcp_connection")
    assert decode_package(app.state.workflow_packages.source(preview["id"])) == decode_package(archive)
    saved = app.state.store.get("workflow", result["workflow_id"])
    with pytest.raises(UserError, match="bundle"):
        app.state.workflow_packages.export(
            app.state.automations.definition(saved).model_dump(), workflow_id=saved["id"]
        )


def test_agent_and_skills_import_inactive_without_grants(app, client, tmp_path):
    model(app, tmp_path, "writer")
    app.state.store.put(
        "skill", {"id": "private-skill", "name": "Style", "content": "Use plain language.", "enabled": True}
    )
    app.state.store.put(
        "agent",
        {
            "id": "private-agent",
            "name": "Writer agent",
            "instructions": "Draft carefully.",
            "model_id": "writer",
            "skill_ids": ["private-skill"],
            "tools": ["workspace_info"],
            "enabled": True,
            "mcp_tools": ["private-mcp:tool"],
        },
    )
    flow = Workflow(
        name="Agent workflow",
        nodes=[
            {"id": "p", "kind": "prompts", "config": {"prompts": ["Hello"]}},
            {"id": "a", "kind": "agent", "config": {"agent_id": "private-agent"}},
        ],
        edges=[{"id": "e", "source": "p", "target": "a"}],
    )
    content = app.state.workflow_packages.export(flow.model_dump())
    assert all(s not in content for s in (b"private-agent", b"private-skill", b"private-mcp", b'"enabled"'))
    preview = app.state.workflow_packages.preview_bytes(content)
    result, job = prepare(app, preview)
    assert job["status"] == "completed" and result["status"] == "ready"
    imported = next(a for a in app.state.store.list("agent") if a["id"] != "private-agent")
    assert not imported["enabled"] and imported["tools"] == imported["mcp_tools"] == []
    assert imported["instructions"] == "Draft carefully."
    assert imported["skill_ids"] != ["private-skill"]
    skill = app.state.store.get("skill", imported["skill_ids"][0])
    assert not skill["enabled"] and skill["content"] == "Use plain language."
    with pytest.raises(UserError, match="Enable"):
        app.state.automations.start(result["workflow_id"])


def test_preparation_wait_does_not_block_compute_and_cancel_keeps_models(app, client, tmp_path):
    value = recipe(app, tmp_path)
    app.state.store.remove_records([("text_model", "source-model")])
    started = threading.Event()

    class Imports:
        def start(self, request, *, kind):
            def download(context):
                model(app, tmp_path, "shared-installed")
                started.set()
                while True:
                    context.check()
                    time.sleep(0.01)

            return app.state.jobs.submit("fake-download", "Download", download, lane="download")

    app.state.workflow_packages.model_imports = Imports()
    preview = app.state.workflow_packages.preview_bytes(json.dumps(value).encode())
    queued = app.state.workflow_packages.prepare(preview["id"], ImportOptions(download_missing=True))
    assert started.wait(3)
    compute = app.state.jobs.submit(
        "fake-compute", "Ready model", lambda context: {"available": True}, lane="compute"
    )
    assert wait_job(app, compute["id"])["status"] == "completed"
    app.state.jobs.cancel(queued["job_id"])
    assert wait_job(app, queued["job_id"])["status"] == "cancelled"
    assert app.state.store.get("text_model", "shared-installed")


def test_prepared_run_rechecks_pinned_model_identity(app, client, tmp_path):
    preview = app.state.workflow_packages.preview_bytes(json.dumps(recipe(app, tmp_path)).encode())
    result, _ = prepare(app, preview)
    saved_model = app.state.store.get("text_model", "source-model")
    app.state.store.put("text_model", {**saved_model, "revision": "f" * 40})
    with pytest.raises(UserError, match="locked requirement"):
        app.state.automations.start(result["workflow_id"])


def test_provider_and_workspace_callbacks_use_distinct_lanes_and_resume_checkpoints(app, client, tmp_path):
    calls = []
    service = app.state.automations

    class Provider:
        def resolve(self, *args, **kwargs):
            return {"id": "remote", "execution": "provider"}

        def reply(self, model, snapshot, settings, context, on_update):
            calls.append(("provider", context.record["lane"]))
            return {"content": "print('ok')"}

    service.text_engine = Provider()
    service.validate_workspace = lambda config: None
    attempts = 0

    def workspace(config, content, context):
        nonlocal attempts
        attempts += 1
        calls.append(("workspace", context.record["lane"]))
        if attempts == 1:
            raise UserError("Workspace unavailable before dispatch")
        return {"content": "ok", "exit_code": 0, "files": [], "run_id": "fake"}

    service.execute_workspace = workspace
    flow = graph("remote")
    data = flow.model_dump()
    data["nodes"].append({"id": "w", "kind": "workspace", "config": {"workspace_id": "test"}})
    data["edges"].append({"id": "to-workspace", "source": "t", "target": "w"})
    saved = service.save(Workflow.model_validate(data))
    run = service.start(saved["id"])
    assert wait_job(app, run["job_id"])["status"] == "failed"
    run = service.get_run(run["id"])
    assert run["steps"][1]["status"] == "completed"
    resumed = service.resume(run["id"])
    assert wait_job(app, resumed["job_id"])["status"] == "completed"
    assert calls == [("provider", "provider"), ("workspace", "container"), ("workspace", "container")]
    final = service.get_run(run["id"])
    assert final["node_outputs"]["w"] == ["ok"] and final["artifacts"][0]["run_id"] == "fake"


def test_unknown_external_outcome_is_never_resumed(app, client):
    service = app.state.automations
    service.validate_workspace = lambda config: None

    def unknown(*args):
        raise OutcomeUnknown("Engine lost after dispatch")

    service.execute_workspace = unknown
    flow = Workflow(
        name="Unknown",
        nodes=[
            {"id": "p", "kind": "prompts", "config": {"prompts": ["print('hello')"]}},
            {"id": "w", "kind": "workspace", "config": {"workspace_id": "fake"}},
        ],
        edges=[{"id": "e", "source": "p", "target": "w"}],
    )
    run = service.start(service.save(flow)["id"])
    assert wait_job(app, run["job_id"])["status"] == "outcome_unknown"
    assert service.get_run(run["id"])["status"] == "outcome_unknown"
    with pytest.raises(UserError, match="unknown"):
        service.resume(run["id"])


def test_provider_export_has_no_connection_identity_and_recipient_validates_binding(app, client):
    class Router:
        def resolve(self, model_id=None, model_ref=None):
            if model_ref and model_ref["connection_id"] != "recipient":
                raise UserError("Missing configured model")
            return {
                "id": "provider:private:remote",
                "model_ref": {
                    "kind": "provider",
                    "connection_id": "private-secret-connection",
                    "remote_model_id": "remote-name",
                },
            }

    class Providers:
        def list(self):
            return [{"id": "recipient", "name": "My connection", "enabled": True}]

    service = app.state.workflow_packages
    service.providers = Providers()
    app.state.automations.text_engine = Router()
    content = service.export(graph("provider:private:remote").model_dump())
    assert b"private-secret-connection" not in content and b"provider:private" not in content
    value = json.loads(content)
    preview = service.preview_bytes(content)
    ref = value["dependencies"][0]["id"]
    with pytest.raises(UserError, match="enabled API"):
        prepare(app, preview, {ref: "missing"})
    result, job = prepare(app, preview, {ref: "recipient"})
    assert job["status"] == "completed"
    saved = app.state.store.get("workflow", result["workflow_id"])
    assert saved["nodes"][1]["config"]["model_ref"] == {
        "kind": "provider",
        "connection_id": "recipient",
        "remote_model_id": "remote-name",
    }


def test_lora_dependency_uses_existing_download_service_and_immutable_filename(app, client, tmp_path):
    dep = {
        "id": "style",
        "name": "Test style",
        "kind": "lora",
        "family": "sdxl",
        "source": {
            "type": "huggingface",
            "repo": "test/style",
            "revision": REVISION,
            "filename": "styles/style.safetensors",
        },
    }
    value = {
        "format": "servus-workflow",
        "format_version": 1,
        "resolution": "locked",
        "workflow": {
            "name": "Label style",
            "schema_version": 1,
            "nodes": [
                {"id": "m", "kind": "models", "config": {"model_refs": ["style"]}},
                {"id": "l", "kind": "labels", "config": {}},
            ],
            "edges": [{"id": "e", "source": "m", "target": "l"}],
        },
        "dependencies": [dep],
        "bindings_required": {},
        "definitions": [],
        "lock": {"version": 1, "dependencies": [dep], "files": []},
    }
    calls = []

    class Imports:
        def start(self, request, *, kind):
            calls.append((request.filename, request.family, request.kind, kind))

            def download(context):
                weights = tmp_path / "lora.safetensors"
                weights.write_bytes(b"fake")
                return app.state.store.put(
                    "model",
                    {
                        "id": "local-style",
                        "name": "Style",
                        "kind": "lora",
                        "family": "sdxl",
                        "repo": "test/style",
                        "revision": REVISION,
                        "signature": f"test/style@{REVISION}:styles/style.safetensors:lora",
                        "format": "single",
                        "path": str(weights),
                    },
                )

            return app.state.jobs.submit("fake-lora", "LoRA", download, lane="download")

    app.state.workflow_packages.model_imports = Imports()
    preview = app.state.workflow_packages.preview_bytes(json.dumps(value).encode())
    result, job = prepare(app, preview, downloads=True)
    assert job["status"] == "completed" and result["status"] == "ready"
    assert calls == [("styles/style.safetensors", "sdxl", "lora", "image")]


def test_v2_multiple_roots_typed_ports_and_completed_outputs(app, client):
    flow = Workflow(
        name="Two roots",
        schema_version=2,
        nodes=[
            {"id": "a", "kind": "prompts", "config": {"prompts": ["one"]}},
            {"id": "b", "kind": "prompts", "config": {"prompts": ["two"]}},
            {"id": "c", "kind": "template", "config": {"template": "Task: {input}"}},
        ],
        edges=[
            {"id": "a-c", "source": "a", "target": "c", "source_port": "prompts", "target_port": "prompts"},
            {"id": "b-c", "source": "b", "target": "c"},
        ],
    )
    service = app.state.automations
    run = service.start(service.save(flow)["id"])
    assert wait_job(app, run["job_id"])["status"] == "completed"
    assert service.get_run(run["id"])["node_outputs"]["c"] == ["Task: one", "Task: two"]
    flow.schema_version = 1
    with pytest.raises(UserError, match="one starting"):
        compile_graph(flow)
    flow.schema_version = 2
    flow.edges[0].target_port = "files"
    with pytest.raises(UserError, match="port"):
        compile_graph(flow)


def test_package_http_preview_prepare_source_and_legacy_reader(app, client):
    import base64

    flow = Workflow(
        name="No inference",
        nodes=[
            {"id": "a", "kind": "prompts", "config": {"prompts": ["hello"]}},
            {"id": "b", "kind": "template", "config": {"template": "Task: {input}"}},
        ],
        edges=[{"id": "e", "source": "a", "target": "b"}],
    )
    exported = client.post(
        "/api/automation-packages/export", json={"workflow": flow.model_dump(), "bundle": True}
    )
    assert exported.status_code == 200 and exported.headers["content-type"] == "application/zip"
    response = client.post(
        "/api/automation-packages/preview",
        json={"filename": "sample.servusflow", "content": base64.b64encode(exported.content).decode()},
    )
    assert response.status_code == 200
    package_id = response.json()["id"]
    queued = client.post(f"/api/automation-packages/{package_id}/prepare", json={})
    assert queued.status_code == 202
    assert wait_job(app, queued.json()["job_id"])["status"] == "completed"
    assert client.get(f"/api/automation-packages/{package_id}").json()["status"] == "ready"
    assert decode_package(
        client.get(f"/api/automation-packages/{package_id}/source").content
    ) == decode_package(exported.content)
    legacy = client.post(
        "/api/automation-packages/preview",
        json={"content": base64.b64encode(flow.model_dump_json().encode()).decode()},
    )
    assert legacy.json()["legacy"] is True


@pytest.mark.parametrize("child_status", ["completed", "running", "outcome_unknown"])
def test_resume_recovers_completion_crash_window_and_blocks_inflight_child(app, client, child_status):
    service = app.state.automations
    service.validate_workspace = lambda config: None
    calls = []
    service.execute_workspace = lambda config, content, context: (
        calls.append(content) or {"content": "already done", "files": []}
    )
    flow = Workflow(
        name="Checkpoint",
        nodes=[
            {"id": "p", "kind": "prompts", "config": {"prompts": ["code"]}},
            {"id": "w", "kind": "workspace", "config": {"workspace_id": "fake"}},
        ],
        edges=[{"id": "e", "source": "p", "target": "w"}],
    )
    run = service.start(service.save(flow)["id"])
    assert wait_job(app, run["job_id"])["status"] == "completed"
    run = service.get_run(run["id"])
    step = run["steps"][1]
    child = app.state.store.get("job", step["job_id"])
    child["status"] = child_status
    app.state.store.put("job", child)
    # Simulate a crash between dispatch/completion and parent checkpoint persistence.
    step.pop("job_id")
    step["status"] = "failed"
    run["node_outputs"].pop("w")
    service.update(run["id"], status="failed", steps=run["steps"], node_outputs=run["node_outputs"])
    if child_status == "completed":
        resumed = service.resume(run["id"])
        assert wait_job(app, resumed["job_id"])["status"] == "completed"
        assert calls == ["code"]
        assert service.get_run(run["id"])["node_outputs"]["w"] == ["already done"]
    else:
        with pytest.raises(UserError, match="still running|unknown"):
            service.resume(run["id"])
        assert calls == ["code"]
    # Reset the synthetic in-flight status; this job has no live worker.
    app.state.store.put("job", {**child, "status": "completed"})


def test_declared_weight_integrity_rechecked_before_execution(app, client, tmp_path):
    value = recipe(app, tmp_path)
    value["dependencies"][0]["files"] = [
        {"name": "weights.safetensors", "bytes": 12, "sha256": hashlib.sha256(b"test weights").hexdigest()}
    ]
    value["lock"]["dependencies"] = copy.deepcopy(value["dependencies"])
    preview = app.state.workflow_packages.preview_bytes(json.dumps(value).encode())
    prepared, _ = prepare(app, preview)
    (tmp_path / "source-model" / "weights.safetensors").write_bytes(b"evil weights")
    run = app.state.automations.start(prepared["workflow_id"])
    job = wait_job(app, run["job_id"])
    assert job["status"] == "failed" and "integrity" in job["message"]


def test_export_saved_edits_keeps_new_prompts_and_exact_dependency_inventory(app, client, tmp_path):
    value = recipe(app, tmp_path)
    value["dependencies"][0]["files"] = [
        {"name": "weights.safetensors", "bytes": 12, "sha256": hashlib.sha256(b"test weights").hexdigest()}
    ]
    value["lock"]["dependencies"] = copy.deepcopy(value["dependencies"])
    preview = app.state.workflow_packages.preview_bytes(json.dumps(value).encode())
    prepared, _ = prepare(app, preview)
    saved = app.state.store.get("workflow", prepared["workflow_id"])
    modified = app.state.automations.definition(saved)
    modified.nodes[0].config["prompts"] = ["Keep this edited prompt"]
    app.state.automations.save(modified, saved["id"])
    exported = json.loads(app.state.workflow_packages.export(modified.model_dump(), workflow_id=saved["id"]))
    assert exported["workflow"]["nodes"][0]["config"]["prompts"] == ["Keep this edited prompt"]
    assert exported["dependencies"][0]["files"] == value["dependencies"][0]["files"]
