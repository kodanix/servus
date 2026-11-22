import base64
import io
import threading
import time
import zipfile
from pathlib import Path

import pytest

from servus.core.config import OutcomeUnknown, UserError
from servus.infrastructure.persistence.store import Store
from servus.modules.projects.repository import ProjectRepository
from servus.modules.sandboxes.schemas import ConfigureWorkspace, CreateWorkspace, FileWrite, RunRequest
from servus.modules.sandboxes.service import Sandboxes
from servus.runtime.jobs import Jobs


class FakeEngine:
    requests = []
    fail = False
    removed = []

    def __init__(self, kind):
        self.kind = kind

    def probe(self):
        return {"available": True, "kind": self.kind}

    def prepare(self, template, context):
        return "image@sha256:" + "a" * 64, self.probe()

    def execute(self, record, operation, payload, context):
        self.requests.append(payload)
        if self.fail:
            raise OutcomeUnknown("Engine disappeared")
        return {"exit_code": 0, "stdout": "\x1b[31mhello\x1b[0m", "files": [*payload["files"], {"path": "result.txt", "content": base64.b64encode(b"done").decode()}],
                **({"mcp_result": {"tools": [{"name": "read", "inputSchema": {"type": "object"}}]}} if payload.get("mcp") else {})}

    def remove(self, name, owner, workspace):
        self.removed.append((name, owner, workspace))


@pytest.fixture
def sandbox(settings):
    settings.prepare()
    store = Store(settings)
    jobs = Jobs(store)
    FakeEngine.requests = []
    FakeEngine.fail = False
    FakeEngine.removed = []
    service = Sandboxes(store, jobs, FakeEngine)
    project = ProjectRepository(store).create("Sandbox tests", None)
    yield service, project, store, jobs
    jobs.close()
    store.close()


def wait(jobs, job):
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        value = jobs.outcome(job["id"])
        if value["status"] not in {"queued", "running"}:
            return value
        time.sleep(0.01)
    raise AssertionError("Task did not finish")


def workspace(service, project):
    return service.create(CreateWorkspace(project_id=project["id"]))


def prepared(service, project, jobs):
    record = workspace(service, project)
    assert wait(jobs, service.prepare(record["id"]))["status"] == "completed"
    return service.get(record["id"])


def test_workspace_snapshot_edit_prepare_execute_export(sandbox):
    service, project, store, jobs = sandbox
    record = prepared(service, project, jobs)
    service.write_file(record["id"], FileWrite(path="main.py", content="print('hi')"))
    before = service.get(record["id"])["current_snapshot"]
    outcome = wait(jobs, service.execute(record["id"], RunRequest(argv=["python3", "main.py"])))
    assert outcome["status"] == "completed"
    current = service.get(record["id"])
    assert current["current_snapshot"] != before
    assert current["status"] == "ready" and current["container_name"] is None
    assert service.read_file(record["id"], "result.txt")["content"] == "done"
    assert service.runs(record["id"])[0]["stdout"] == "hello"
    assert Path(record["folder"], "snapshots", before, "main.py").is_file()
    with zipfile.ZipFile(io.BytesIO(service.export(record["id"]))) as archive:
        assert sorted(archive.namelist()) == ["main.py", "result.txt"]
        assert archive.read("result.txt") == b"done"
    assert service.prepare_backup()["complete"]


def test_failed_unknown_run_keeps_last_snapshot_and_is_not_retryable(sandbox):
    service, project, _, jobs = sandbox
    record = prepared(service, project, jobs)
    service.write_file(record["id"], FileWrite(path="keep.txt", content="saved"))
    before = service.get(record["id"])["current_snapshot"]
    FakeEngine.fail = True
    outcome = wait(jobs, service.execute(record["id"], RunRequest(argv=["python3", "-c", "pass"])))
    assert outcome["status"] == "outcome_unknown"
    assert service.get(record["id"])["current_snapshot"] == before
    assert service.read_file(record["id"], "keep.txt")["content"] == "saved"
    assert FakeEngine.removed


def test_confined_file_edits_stale_hash_and_foreign_snapshot(sandbox):
    service, project, _, _ = sandbox
    record = workspace(service, project)
    service.write_file(record["id"], FileWrite(path="main.py", content="first"))
    original = service.read_file(record["id"], "main.py")
    service.write_file(record["id"], FileWrite(path="main.py", content="second"))
    with pytest.raises(UserError, match="changed"):
        service.write_file(record["id"], FileWrite(path="main.py", content="third", expected_sha256=original["sha256"]))
    with pytest.raises(UserError):
        service.write_file(record["id"], FileWrite(path="../project.json", content="bad"))
    current = service.get(record["id"])
    file = Path(current["folder"], "snapshots", current["current_snapshot"], "main.py")
    file.write_text("outside change")
    with pytest.raises(UserError, match="changed outside"):
        service.read_file(record["id"], "main.py")


def test_recipe_changes_require_reprepare_and_permission_revocation(sandbox):
    service, project, _, jobs = sandbox
    record = prepared(service, project, jobs)
    changed = service.configure(record["id"], ConfigureWorkspace(recipe={**record["recipe"], "cpus": 2}))
    assert changed["image_digest"] is None and changed["status"] == "draft"
    with pytest.raises(UserError, match="Prepare"):
        service.execute(record["id"], RunRequest(argv=["python3", "main.py"]))
    assert not changed["assistant_enabled"]


def test_workflow_requires_target_project_and_workspace_grant(sandbox):
    service, project, _, jobs = sandbox
    record = prepared(service, project, jobs)
    context = type("Context", (), {"record": {"id": "workflow"}, "update": lambda *_: None, "check": lambda *_: None})()
    config = {"workspace_id": record["id"], "project_id": project["id"], "filename": "main.py", "argv": ["python3", "main.py"]}
    with pytest.raises(UserError, match="enable assistant"):
        service.workflow_execute(config, "print(1)", context)
    service.configure(record["id"], ConfigureWorkspace(assistant_enabled=True))
    with pytest.raises(UserError):
        service.workflow_execute({**config, "project_id": "other"}, "print(1)", context)
    assert service.workflow_execute(config, "print(1)", context)["exit_code"] == 0


def test_mcp_runs_in_container_and_requires_workspace_grant(sandbox):
    service, project, _, jobs = sandbox
    record = prepared(service, project, jobs)
    connection = {"name": "Tools", "workspace_id": record["id"], "command": "python3", "args": ["server.py"]}
    with pytest.raises(UserError, match="assistant access"):
        service.mcp_exchange(connection)
    service.configure(record["id"], ConfigureWorkspace(assistant_enabled=True))
    assert service.mcp_exchange(connection)[0]["name"] == "read"
    assert FakeEngine.requests[-1]["mcp"]["argv"] == ["python3", "server.py"]


def test_project_backup_delete_block_live_scratch_and_reconcile(sandbox):
    service, project, store, _ = sandbox
    record = workspace(service, project)
    record.update(status="running", engine="docker", container_name="servus-owned-run")
    store.put("sandbox", record)
    with pytest.raises(UserError):
        service.prepare_backup()
    with pytest.raises(UserError):
        service.project_deletion_preview(project["id"])
    service.reconcile()
    assert FakeEngine.removed[-1] == ("servus-owned-run", service.owner_id, record["id"])
    assert service.get(record["id"])["status"] == "interrupted"
    assert service.project_deletion_preview(project["id"])["workspace_count"] == 1


def test_delete_requires_exact_confirmation_and_keeps_other_workspace(sandbox):
    service, project, store, _ = sandbox
    record = workspace(service, project)
    other = workspace(service, project)
    service.write_file(record["id"], FileWrite(path="source.py", content="work"))
    for index in range(60):
        store.put("sandbox_run", {"id": str(index), "workspace_id": record["id"], "created_at": str(index)})
    store.put("sandbox_run", {"id": "other-run", "workspace_id": other["id"], "created_at": "0"})
    with pytest.raises(UserError, match="Type"):
        service.delete(record["id"], "wrong")
    service.delete(record["id"], record["name"])
    assert not Path(record["folder"]).exists()
    assert service.get(other["id"])
    assert [row["id"] for row in store.list("sandbox_run")] == ["other-run"]
    assert store.list("model") == []


def test_restore_clears_original_engine_authority(sandbox):
    service, project, _, _ = sandbox
    original = workspace(service, project)
    original.update(owner_id="foreign", container_name="other-container", engine="docker", image_digest="other", assistant_enabled=True)
    restored = service.restored_record(original, Path(project["folder"]) / "workspaces" / original["id"])
    assert restored["owner_id"] == service.owner_id
    assert restored["container_name"] is None and restored["image_digest"] is None
    assert restored["status"] == "stopped"
    assert restored["assistant_enabled"] is False


def test_malformed_workspace_does_not_prevent_startup_or_expose_authority(sandbox):
    service, project, store, _ = sandbox
    record = workspace(service, project)
    store.put("sandbox", {"id": "broken", "project_id": project["id"], "name": "Broken"})
    with pytest.raises(UserError, match="incomplete"):
        service.get("broken")
    service.reconcile()
    service.close()
    values = service.list(project["id"])
    unavailable = next(item for item in values if item["id"] == "broken")
    assert unavailable["status"] == "unavailable" and not unavailable["assistant_enabled"]
    assert service.get(record["id"])["status"] == "draft"
    with pytest.raises(UserError):
        service.prepare_backup()
    with pytest.raises(UserError):
        service.project_deletion_preview(project["id"])


def test_assistant_workspace_grant_is_rechecked_after_queue_wait(sandbox):
    service, project, _, jobs = sandbox
    record = prepared(service, project, jobs)
    service.configure(record["id"], ConfigureWorkspace(assistant_enabled=True))
    release = threading.Event()
    started = [threading.Event(), threading.Event()]

    def occupy(context, ready):
        ready.set()
        assert release.wait(5)

    blockers = [jobs.submit("sandbox-test", "Occupied lane", lambda ctx, ready=ready: occupy(ctx, ready), lane="container") for ready in started]
    assert all(ready.wait(2) for ready in started)
    try:
        job = service.execute(record["id"], RunRequest(argv=["python3", "-c", "pass"]), require_assistant=True)
        service.configure(record["id"], ConfigureWorkspace(assistant_enabled=False))
    finally:
        release.set()
    assert wait(jobs, job)["status"] == "failed"
    assert not FakeEngine.requests
    for blocker in blockers:
        assert wait(jobs, blocker)["status"] == "completed"


def test_confirmed_deletion_can_resume_after_owned_folder_was_removed(sandbox):
    import shutil

    service, project, store, _ = sandbox
    record = workspace(service, project)
    record["status"] = "deleting"
    store.put("sandbox", record)
    shutil.rmtree(record["folder"])
    assert service.delete(record["id"], record["name"])["deleted"] == record["id"]
    assert store.list("sandbox") == []
