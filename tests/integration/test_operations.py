import json
import os
import sqlite3
import threading
import time
import zipfile
from pathlib import Path

import pytest
from PIL import Image
from test_text import Recorder, complete, create, install, send

from servus.core.config import Settings, UserError
from servus.infrastructure.persistence.store import Store
from servus.modules.images.repository import ImageRepository
from servus.modules.models.image_imports import ModelLibrary
from servus.modules.models.text_imports import TextModels
from servus.modules.projects.repository import ProjectRepository
from servus.runtime.jobs import Jobs
from servus.runtime.supervisor import ModelRuntime


def done(store, job, timeout=15):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        result = store.get("job", job["id"])
        if result["status"] in {"completed", "failed", "cancelled"}:
            return result
        time.sleep(0.02)
    raise AssertionError("Task did not finish")


def subprocess_fixture(settings, pipe, cancel):
    while True:
        command, args, record, provenance = pipe.recv()
        pipe.send(("progress", (10, "Fixture worker ready", {})))
        if command == "crash":
            os._exit(7)
        if command == "hang":
            time.sleep(30)  # Deliberately ignores cooperative cancellation.
        if command in {"silent-inference", "progressing-inference"}:
            pipe.send(("progress", (5, "Reading context", {"inference_activity": True})))
            for _ in range(5):
                time.sleep(0.15)
                if command == "progressing-inference":
                    pipe.send(("progress", (5, "More prompt tokens", {"inference_activity": True})))
                else:
                    pipe.send(("state", {"loaded_id": "fixture"}))
        pipe.send(("state", {"loaded_id": "fixture", "rss_bytes": 1234}))
        pipe.send(("result", {"pid": os.getpid(), "value": args}))


def test_download_and_compute_are_independent_and_compute_is_serial(client, app):
    started, release, first, second = (threading.Event() for _ in range(4))
    download = app.state.jobs.submit("download", "Held download", lambda c: (started.set(), release.wait(5)))
    assert started.wait(2)
    compute = app.state.jobs.submit("text", "Ready chat", lambda c: {"ran": True})
    assert done(app.state.store, compute)["result"] == {"ran": True}
    assert app.state.store.get("job", download["id"])["status"] == "running"
    a = app.state.jobs.submit("text", "First", lambda c: (first.set(), release.wait(5)))
    assert first.wait(2)
    b = app.state.jobs.submit("text", "Second", lambda c: second.set())
    assert not second.wait(0.1)
    assert client.get("/api/runtime").status_code == 200
    release.set()
    for job in [a, b, download]:
        assert done(app.state.store, job)["status"] == "completed"


def test_worker_crash_hard_cancel_restart_and_idle_release(app):
    runtime = ModelRuntime(app.state.store, target=subprocess_fixture)
    jobs, store = app.state.jobs, app.state.store

    def submit(command):
        return jobs.submit("text", command, lambda c: runtime.call(command, [], c))

    try:
        first = done(store, submit("ping"))
        assert first["result"]["pid"] != os.getpid()
        crash = done(store, submit("crash"))
        assert crash["status"] == "failed" and "ran out of memory" in crash["message"]
        next_job = done(store, submit("ping"))
        assert next_job["result"]["pid"] != first["result"]["pid"]
        hang = submit("hang")
        deadline = time.monotonic() + 5
        while store.get("job", hang["id"])["progress"] != 10 and time.monotonic() < deadline:
            time.sleep(0.02)
        jobs.cancel(hang["id"])
        assert done(store, hang, timeout=8)["status"] == "cancelled"
        assert not runtime.status()["alive"]
        assert done(store, submit("ping"))["status"] == "completed"
        runtime.configure(1)
        runtime.last_used -= 65
        deadline = time.monotonic() + 3
        while runtime.status()["alive"] and time.monotonic() < deadline:
            time.sleep(0.05)
        assert not runtime.status()["alive"]
    finally:
        runtime.close()


def test_default_keep_loaded_reuses_worker_after_long_idle_and_manual_unload(app):
    runtime = ModelRuntime(app.state.store, target=subprocess_fixture)
    jobs, store = app.state.jobs, app.state.store

    def ping():
        return done(store, jobs.submit("text", "Retention check", lambda c: runtime.call("ping", [], c)))

    try:
        first = ping()
        assert runtime.status()["idle_minutes"] == 0
        runtime.last_used -= 3600
        # Let the actual idle monitor tick with an hour of elapsed inactivity.
        time.sleep(1.2)
        assert runtime.status()["alive"]
        second = ping()
        assert second["result"]["pid"] == first["result"]["pid"]
        runtime.unload()
        assert not runtime.status()["alive"]
        assert ping()["result"]["pid"] != first["result"]["pid"]
    finally:
        runtime.close()


def test_inference_watchdog_requires_actual_progress_and_allows_recovery(app, monkeypatch):
    monkeypatch.setattr("servus.runtime.supervisor.INFERENCE_SILENCE_SECONDS", 0.35)
    runtime = ModelRuntime(app.state.store, target=subprocess_fixture)
    jobs, store = app.state.jobs, app.state.store

    def run(command):
        return done(store, jobs.submit("text", command, lambda c: runtime.call(command, [], c)))

    try:
        assert run("progressing-inference")["status"] == "completed"
        stalled = run("silent-inference")
        assert stalled["status"] == "failed" and "no progress" in stalled["message"]
        assert not runtime.status()["alive"]
        assert run("ping")["status"] == "completed"
    finally:
        runtime.close()


def test_idle_unloading_is_opt_in_and_keep_loaded_persists(client, app):
    assert client.get("/api/runtime").json()["idle_minutes"] == 0
    for minutes in (5, 0):
        assert client.put("/api/runtime/preferences", json={"idle_minutes": minutes}).status_code == 200
        restored = ModelRuntime(app.state.store, target=subprocess_fixture)
        try:
            assert restored.status()["idle_minutes"] == minutes
        finally:
            restored.close()


def test_upgrade_backup_and_durable_file_replay(settings, monkeypatch):
    settings.prepare()
    with sqlite3.connect(settings.data_dir / "library.sqlite3") as db:
        db.execute("CREATE TABLE records (kind TEXT, id TEXT PRIMARY KEY, body TEXT)")
        db.execute("INSERT INTO records VALUES ('test', 'old', '{\"id\":\"old\"}')")
    store = Store(settings)
    assert list((settings.data_dir / "upgrade-backups").glob("*.sqlite3"))
    destination = settings.data_dir / "test.json"
    with monkeypatch.context() as patch:
        patch.setattr(
            "servus.infrastructure.filesystem.atomic.write_json",
            lambda *args: (_ for _ in ()).throw(OSError("disk unavailable")),
        )
        with pytest.raises(OSError):
            store.persist("test", {"id": "new", "value": 42}, destination)
    assert store.get("test", "new")["value"] == 42
    assert not destination.exists()
    store.close()
    store = Store(settings)
    assert json.loads(destination.read_text())["value"] == 42
    assert store.db.execute("SELECT COUNT(*) FROM file_writes").fetchone()[0] == 0
    store.close()


def test_newer_catalogue_is_never_downgraded(settings):
    settings.prepare()
    with sqlite3.connect(settings.data_dir / "library.sqlite3") as db:
        db.execute("PRAGMA user_version=999")
    with pytest.raises(UserError, match="newer"):
        Store(settings)


def test_chat_edit_branch_duplicate_and_saved_retry(client, app, tmp_path):
    model = install(app, tmp_path)
    recorder = Recorder()
    app.state.chats.engine = recorder
    chat = create(client, model["id"])
    chat = send(client, chat, "original question")
    original = json.loads(json.dumps(chat))
    duplicate = client.post(f"/api/text/chats/{chat['id']}/copy", json={}).json()
    assert [m["content"] for m in duplicate["messages"]] == [m["content"] for m in chat["messages"]]
    assert duplicate["messages"][0]["id"] != chat["messages"][0]["id"]
    branch = client.post(
        f"/api/text/chats/{chat['id']}/revise",
        json={"message_id": chat["messages"][0]["id"], "content": "edited question"},
    ).json()
    branch = complete(client, branch["id"])
    assert branch["messages"][0]["content"] == "edited question"
    assert branch["assistant_enabled"] is False
    assert client.get(f"/api/text/chats/{chat['id']}").json()["messages"] == original["messages"]
    job = app.state.store.get("job", chat["messages"][-1]["job_id"])
    job.update(status="failed", interrupted=True)
    app.state.store.put("job", job)
    client.patch(f"/api/text/chats/{chat['id']}", json={"temperature": 1.2, "system_prompt": "changed later"})
    result = client.post(f"/api/jobs/{job['id']}/retry", json={})
    assert result.status_code == 202, result.text
    retried = done(app.state.store, result.json())
    assert retried["status"] == "completed", retried
    assert recorder.snapshots[-1] == job["payload"]["snapshot"]
    new_chat = app.state.chats.get(retried["result"]["chat_id"])
    assert new_chat["temperature"] == job["payload"]["settings"]["temperature"]


def test_profiles_restrict_without_changing_global_permissions(client, app, tmp_path):
    from servus.modules.extensions.schemas import Skill

    model = install(app, tmp_path)
    skill = app.state.extensions.save_skill(
        Skill(name="Writing skill", content="WRITE CLEARLY", enabled=True, model_ids=[model["id"]])
    )
    fields = {
        "name": "Writer",
        "model_id": model["id"],
        "skill_ids": [skill["id"]],
        "mcp_tools": [],
        "temperature": 0.3,
    }
    profile = client.post("/api/text/profiles", json=fields)
    assert profile.status_code == 201, profile.text
    chat = client.post(f"/api/text/profiles/{profile.json()['id']}/apply", json={}).json()
    assert chat["temperature"] == 0.3 and chat["mcp_tools"] == []
    app.state.chats.engine = Recorder()
    send(client, chat, "write")
    assert "WRITE CLEARLY" in app.state.chats.engine.snapshots[-1]["system_prompt"]
    assert app.state.store.get("skill", skill["id"])["enabled"]
    assert client.post("/api/text/profiles", json={**fields, "mcp_tools": ["fake:tool"]}).status_code == 400
    route = f"/api/text/profiles/{profile.json()['id']}/delete"
    assert client.post(route, json={"confirmation": "wrong"}).status_code == 400
    assert client.post(route, json={"confirmation": "Writer"}).status_code == 200
    assert client.get(f"/api/text/chats/{chat['id']}").json()["temperature"] == 0.3


def test_profile_mcp_restriction_is_enforced_at_call_and_confirmation(app):
    from test_extensions import connection

    from servus.modules.extensions.schemas import ToolCall

    record = connection(app)
    app.state.store.put(
        "chat", {"id": "policy", "model_id": "text", "assistant_enabled": True, "mcp_tools": []}
    )
    service = app.state.extensions
    actor = {"source": "assistant", "chat_id": "policy"}
    with pytest.raises(UserError, match="not enabled"):
        service.call(
            "text", ToolCall(connection_id=record["id"], tool="echo", arguments={"text": "x"}), actor
        )
    app.state.store.put(
        "chat",
        {
            "id": "policy",
            "model_id": "text",
            "assistant_enabled": True,
            "mcp_tools": [record["id"] + ":delete_item"],
        },
    )
    pending = service.call(
        "text", ToolCall(connection_id=record["id"], tool="delete_item", arguments={"id": "x"}), actor
    )
    app.state.store.put(
        "chat", {"id": "policy", "model_id": "text", "assistant_enabled": True, "mcp_tools": []}
    )
    with pytest.raises(UserError, match="changed"):
        service.confirm(pending["approval_id"], "delete_item")


@pytest.mark.parametrize("weights", [False, True])
def test_backup_restore_rebases_files_and_preserves_live_workspace(client, app, tmp_path, weights):
    model = install(app, tmp_path)
    chat = create(client, model["id"])
    project = ProjectRepository(app.state.store).create("Backup project")
    output = ImageRepository(app.state.store).save(
        project["id"], Image.new("RGB", (3, 5)), {"prompt": "fixture"}
    )
    backup_dir = tmp_path / "backups"
    backup_dir.mkdir()
    response = client.post("/api/backups", json={"destination": str(backup_dir), "include_models": weights})
    assert response.status_code == 202, response.text
    backup = done(app.state.store, response.json())
    assert backup["status"] == "completed", backup
    target = tmp_path / "restored"
    response = client.post(
        "/api/backups/restore", json={"source": backup["result"]["path"], "destination": str(target)}
    )
    assert response.status_code == 202, response.text
    restored_job = done(app.state.store, response.json())
    assert restored_job["status"] == "completed", restored_job
    restored = Store(Settings(data_dir=target / "data", projects_dir=target / "projects"))
    try:
        assert Path(restored.get("chat", chat["id"])["folder"]).is_relative_to(target)
        assert ImageRepository(restored).path(output["id"]).is_file()
        restored_model = Path(restored.get("text_model", model["id"])["path"])
        assert restored_model.exists()
        assert restored_model.is_relative_to(target) == weights
        assert (target / "Start-Restored-Servus.cmd").exists()
    finally:
        restored.close()
    assert ImageRepository(app.state.store).path(output["id"]).is_file()
    assert app.state.store.get("chat", chat["id"])["folder"] == chat["folder"]


def test_model_move_verifies_switches_and_requires_confirmed_cleanup(client, app, tmp_path):
    root = app.state.text_models.root
    folder = root / "fixture"
    folder.mkdir()
    (folder / "weights.safetensors").write_bytes(b"weights")
    app.state.store.put("text_model", {"id": "moving", "name": "Fixture", "path": str(folder)})
    target = tmp_path / "new-library"
    request = {"destination": str(target)}
    assert client.post("/api/storage/move/preview", json=request).json()["bytes"] == 7
    result = done(app.state.store, client.post("/api/storage/move", json=request).json())
    assert result["status"] == "completed", result
    new = Path(app.state.store.get("text_model", "moving")["path"])
    assert new == target / "text/fixture"
    assert (new / "weights.safetensors").read_bytes() == b"weights"
    assert (folder / "weights.safetensors").exists()
    assert TextModels(app.state.store, ModelLibrary(app.state.store)).root == target / "text"
    route = f"/api/storage/moves/{result['result']['move_id']}/cleanup"
    assert client.post(route, json={"confirmation": "wrong"}).status_code == 400
    (root / "keep-my-note.txt").write_text("user added this after the move")
    cleaned = done(app.state.store, client.post(route, json={"confirmation": "DELETE OLD COPIES"}).json())
    assert cleaned["status"] == "completed", cleaned
    assert not (folder / "weights.safetensors").exists()
    assert (root / "keep-my-note.txt").exists()
    assert (new / "weights.safetensors").exists()


def test_restore_rejects_path_traversal_and_overwrite(app, tmp_path):
    path = tmp_path / "bad.zip"
    manifest = {
        "format": "servus-backup",
        "version": 1,
        "catalogue_version": 1,
        "files": [{"name": "../outside.txt", "bytes": 1}],
    }
    with zipfile.ZipFile(path, "w") as archive:
        archive.writestr("manifest.json", json.dumps(manifest))
        archive.writestr("../outside.txt", "x")
    with pytest.raises(UserError, match="unsafe"):
        app.state.workspace_files.inspect_backup(str(path))
    with pytest.raises(UserError, match="already exist"):
        app.state.workspace_files.restore(str(path), str(tmp_path))


def test_benchmark_is_opt_in_and_saves_configuration_without_chat(client, app, tmp_path):
    model = install(app, tmp_path)
    app.state.benchmarks.engine = Recorder()
    assert client.get("/api/benchmarks").json() == []
    response = client.post(
        "/api/benchmarks", json={"model_id": model["id"], "max_tokens": 64, "context_window": 2048}
    )
    assert response.status_code == 202, response.text
    assert done(app.state.store, response.json())["status"] == "completed"
    result = client.get("/api/benchmarks").json()[0]
    assert result["configuration"]["max_tokens"] == 64
    assert result["configuration"]["context_window"] == 2048
    assert app.state.store.list("chat") == []


def test_interrupted_retry_payload_survives_restart(settings):
    settings.prepare()
    store = Store(settings)
    store.put(
        "job",
        {
            "id": "pending",
            "kind": "download",
            "status": "running",
            "payload_version": 1,
            "payload": {"request": {"source": "owner/model"}},
            "created_at": "x",
        },
    )
    store.close()
    store = Store(settings)
    jobs = Jobs(store)
    try:
        received = []
        jobs.retry_handlers["download"] = lambda payload, token: (
            received.append(payload) or jobs.submit("download", "Retried", lambda c: 42, payload=payload)
        )
        assert store.get("job", "pending")["interrupted"]
        result = jobs.retry("pending")
        assert done(store, result)["result"] == 42
        assert received[0]["request"]["source"] == "owner/model"
    finally:
        jobs.close()
        store.close()


def test_binary_output_and_sidecar_replay_after_interruption(app, monkeypatch):
    store = app.state.store
    project = ProjectRepository(store).create("Crash replay")
    with monkeypatch.context() as patch:
        patch.setattr(store, "flush_files", lambda: (_ for _ in ()).throw(OSError("interrupted")))
        with pytest.raises(OSError):
            ImageRepository(store).save(project["id"], Image.new("RGB", (4, 4)), {"prompt": "persist me"})
    assert store.db.execute("SELECT COUNT(*) FROM file_moves").fetchone()[0] == 1
    store.flush_files()
    output = ImageRepository(store).list(project["id"])[0]
    assert ImageRepository(store).path(output["id"]).is_file()
    assert (
        json.loads(ImageRepository(store).path(output["id"]).with_suffix(".json").read_text())["prompt"]
        == "persist me"
    )
    assert store.get("project", project["id"])["image_count"] == 1


def test_backup_checksum_corruption_does_not_publish_workspace(client, app, tmp_path):
    create(client, install(app, tmp_path)["id"])
    parent = tmp_path / "backup-check"
    parent.mkdir()
    job = done(app.state.store, client.post("/api/backups", json={"destination": str(parent)}).json())
    original = Path(job["result"]["path"])
    broken = parent / "bad.zip"
    with zipfile.ZipFile(original) as source, zipfile.ZipFile(broken, "w") as target:
        for entry in source.infolist():
            value = source.read(entry)
            if entry.filename == "manifest.json":
                manifest = json.loads(value)
                manifest["files"][0]["sha256"] = "0" * 64
                value = json.dumps(manifest).encode()
            target.writestr(entry.filename, value)
    destination = tmp_path / "must-not-publish"
    response = client.post(
        "/api/backups/restore", json={"source": str(broken), "destination": str(destination)}
    )
    failed = done(app.state.store, response.json())
    assert failed["status"] == "failed" and "checksum" in failed["message"]
    assert not destination.exists()
    assert len(app.state.store.list("chat")) == 1


def test_import_token_is_never_persisted_and_retry_requests_it_again(client, app, monkeypatch):
    def fail(request, context):
        raise UserError("Import interrupted")

    monkeypatch.setattr(app.state.text_models, "import_hub", fail)
    response = client.post(
        "/api/text/models/hub", json={"source": "owner/model", "token": "private-test-token"}
    )
    failed = done(app.state.store, response.json())
    assert failed["payload"]["requires_token"]
    assert "private-test-token" not in json.dumps(failed)
    assert client.post(f"/api/jobs/{failed['id']}/retry", json={}).status_code == 400
    retry = client.post(f"/api/jobs/{failed['id']}/retry", json={"token": "second-private-token"})
    assert retry.status_code == 202
    assert "second-private-token" not in json.dumps(done(app.state.store, retry.json()))


def test_runtime_reset_endpoint_stops_busy_worker_and_serves_requests(client, app):
    runtime = app.state.runtime
    runtime.target = subprocess_fixture
    job = app.state.jobs.submit("text", "Stuck fixture", lambda c: runtime.call("hang", [], c))
    deadline = time.monotonic() + 5
    while app.state.store.get("job", job["id"])["progress"] != 10 and time.monotonic() < deadline:
        time.sleep(0.02)
    assert client.post("/api/runtime/unload", json={}).status_code == 400
    assert client.get("/api/activity").status_code == 200
    assert client.post("/api/runtime/restart", json={}).status_code == 200
    assert done(app.state.store, job)["status"] == "failed"
    following = app.state.jobs.submit("text", "Recovered", lambda c: runtime.call("ping", [], c))
    assert done(app.state.store, following)["status"] == "completed"


def test_reply_interrupted_before_job_assignment_can_be_retried(client, app, tmp_path):
    chat = create(client, install(app, tmp_path)["id"])
    chat["messages"] = [
        {"id": "u", "role": "user", "content": "Recover me", "status": "completed"},
        {"id": "a", "role": "assistant", "content": "", "status": "queued"},
    ]
    app.state.chats.persist(chat)
    recovered = client.get(f"/api/text/chats/{chat['id']}").json()
    assert recovered["messages"][-1]["status"] == "failed"
    app.state.chats.engine = Recorder()
    response = client.post(f"/api/text/chats/{chat['id']}/revise", json={"message_id": "a"})
    assert response.status_code == 202
    assert complete(client, response.json()["id"])["messages"][-1]["status"] == "completed"
