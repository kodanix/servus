"""Workspace lifecycle, immutable saved snapshots and authorized CPU execution."""

import base64
import io
import shutil
import threading
import time
import zipfile
from pathlib import Path

from servus.core.config import Cancelled, OutcomeUnknown, UserError
from servus.core.identity import now, uid
from servus.infrastructure.containers.dependencies import download_dependencies
from servus.infrastructure.containers.engine import TEMPLATES, ContainerEngine, engines
from servus.infrastructure.filesystem.workspace_files import (
    checked_root,
    clean_path,
    decode_files,
    digest,
    encode_files,
    load_snapshot,
    sanitized_log,
)
from servus.modules.sandboxes.schemas import ConfigureWorkspace, CreateWorkspace, FileWrite, RunRequest

ACTIVE = {"preparing", "running", "reconciling"}


class Sandboxes:
    def __init__(self, store, jobs, engine_factory=ContainerEngine):
        self.store, self.jobs, self.engine_factory = store, jobs, engine_factory
        self.lock = threading.RLock()
        self.active = set()
        with store.transaction():
            try:
                settings = store.get("settings", "sandbox-owner")
            except UserError:
                settings = {"id": "sandbox-owner", "owner_id": uid()}
                store.put("settings", settings)
        self.owner_id = settings["owner_id"]

    def capabilities(self):
        return {"engines": engines(), "templates": [
            {"id": key, "name": "Python 3.12" if key == "python" else "Node.js 22", "image": value["image"]}
            for key, value in TEMPLATES.items()], "network": "none", "gpu": False,
            "storage": "Files are saved after each completed command. Running scratch is temporary; a crash keeps the previous saved snapshot.",
            "limits": "CPU-only, no host folders or secrets. Task code runs as a non-root user; a trusted in-container supervisor collects files."}

    def project(self, project_id):
        project = self.store.get("project", project_id)
        if project.get("archived"):
            raise UserError("Restore this project before changing its workspace.")
        checked_root(Path(project["folder"]))
        return project

    def get(self, workspace_id):
        record = self.store.get("sandbox", workspace_id)
        if any(not record.get(key) for key in ("id", "project_id", "folder", "owner_id", "recipe", "status")):
            raise UserError("This workspace definition is incomplete. Restore its saved definition before using it.")
        project = self.store.get("project", record["project_id"])
        if not project.get("folder"):
            raise UserError("This workspace's project folder is unavailable.")
        expected = Path(project["folder"]) / "workspaces" / record["id"]
        if Path(record["folder"]) != expected or record.get("owner_id") != self.owner_id:
            raise UserError("The workspace ownership changed. Restore its definition into this installation.")
        checked_root(expected)
        if record["status"] in ACTIVE and record.get("job_id") and record["id"] not in self.active and not record.get("container_name"):
            outcome = self.jobs.outcome(record["job_id"])
            if outcome["status"] not in {"queued", "running"}:
                record.update(status="stopped" if outcome["status"] == "cancelled" else "interrupted",
                              message="The task did not start or was interrupted. Saved files are unchanged.")
                self.persist(record)
        return record

    def list(self, project_id=None):
        values = []
        for row in self.store.list("sandbox"):
            if project_id is not None and row.get("project_id") != project_id:
                continue
            try:
                values.append(self.get(row["id"]))
            except (UserError, KeyError, TypeError, OSError) as exc:
                values.append({"id": row.get("id", ""), "project_id": row.get("project_id", ""),
                               "name": row.get("name", "Unavailable workspace"), "status": "unavailable", "created_at": row.get("created_at", ""),
                               "message": str(exc) if isinstance(exc, UserError) else "This workspace definition could not be read.",
                               "files": [], "folder": "", "recipe": {"template": "python", "engine": "auto", "cpus": 1, "memory_mb": 512, "scratch_mb": 64, "timeout_seconds": 60, "dependencies": []},
                               "assistant_enabled": False, "image_digest": None, "engine": None})
        return sorted(values, key=lambda row: row["created_at"])

    def persist(self, record):
        record["updated_at"] = now()
        self.store.persist("sandbox", record, Path(record["folder"]) / "workspace.json")
        return record

    def idle(self, record):
        self.project(record["project_id"])
        if record["id"] in self.active or record["status"] in ACTIVE or record.get("container_name"):
            raise UserError("Stop or reconcile the workspace before changing its files or settings.")

    def create(self, request: CreateWorkspace):
        with self.lock:
            project = self.project(request.project_id)
            if len(self.list(request.project_id)) >= 10:
                raise UserError("A project can have up to ten workspaces.")
            workspace_id = uid()
            folder = checked_root(Path(project["folder"]) / "workspaces" / workspace_id)
            folder.mkdir(parents=True)
            record = {"id": workspace_id, "project_id": project["id"], "name": request.name.strip() or "Code workspace",
                      "owner_id": self.owner_id, "folder": str(folder), "recipe": request.recipe.model_dump(),
                      "assistant_enabled": request.assistant_enabled, "status": "draft", "created_at": now(),
                      "current_snapshot": None, "files": [], "image_digest": None, "engine": None,
                      "container_name": None, "dependency_files": [], "last_run_id": None, "message": "Prepare the environment, then run a command."}
            return self.persist(record)

    def configure(self, workspace_id, request: ConfigureWorkspace):
        with self.lock:
            record = self.get(workspace_id)
            # Revocation remains possible while work is active; stop requests are separate.
            if request.model_dump(exclude_none=True) == {"assistant_enabled": False}:
                record["assistant_enabled"] = False
                return self.persist(record)
            self.idle(record)
            changes = request.model_dump(exclude_none=True)
            if "recipe" in changes and changes["recipe"] != record["recipe"]:
                changes.update(image_digest=None, engine=None, dependency_files=[], status="draft")
            record.update(changes)
            return self.persist(record)

    def files(self, record):
        if not record.get("current_snapshot"):
            return {}
        snapshot = record["current_snapshot"]
        if not isinstance(snapshot, str) or len(snapshot) != 32 or any(c not in "0123456789abcdef" for c in snapshot):
            raise UserError("The saved workspace snapshot identity is invalid.")
        return load_snapshot(Path(record["folder"]) / "snapshots" / snapshot, record["files"])

    def save_snapshot(self, record, files):
        # Snapshot files are fully staged before the catalogue points at them; old snapshots remain recoverable.
        files = decode_files(encode_files(files))
        snapshots = checked_root(Path(record["folder"]) / "snapshots")
        retained = sum(path.stat().st_size for path in snapshots.rglob("*") if path.is_file()) if snapshots.exists() else 0
        if retained + sum(len(body) for body in files.values()) > 512 * 1024**2:
            raise UserError("This workspace has reached its 512 MiB saved-history limit. Export the files and create a fresh workspace.")
        snapshot = uid()
        root = checked_root(Path(record["folder"]) / "snapshots" / snapshot)
        root.mkdir(parents=True)
        inventory = []
        for name, content in sorted(files.items()):
            target = root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open("xb") as output:
                output.write(content)
            inventory.append({"path": name, "bytes": len(content), "sha256": digest(content)})
        record.update(current_snapshot=snapshot, files=inventory, bytes=sum(item["bytes"] for item in inventory))
        return self.persist(record)

    def read_file(self, workspace_id, path):
        record = self.get(workspace_id)
        path = clean_path(path)
        body = self.files(record).get(path)
        if body is None:
            raise UserError("This workspace file was not found.")
        if len(body) > 512 * 1024:
            raise UserError("This file is too large for the editor. Download the workspace files instead.")
        try:
            content = body.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise UserError("This is a binary file. Download the workspace files to view it.") from exc
        return {"path": path, "content": content, "sha256": digest(body)}

    def write_file(self, workspace_id, request: FileWrite):
        with self.lock:
            record = self.get(workspace_id)
            self.idle(record)
            path = clean_path(request.path)
            files = self.files(record)
            if request.expected_sha256 is not None and digest(files.get(path, b"")) != request.expected_sha256:
                raise UserError("This file changed since you opened it. Reload it before saving.")
            files[path] = request.content.encode("utf-8")
            return self.save_snapshot(record, files)

    def select_engine(self, preference):
        if preference != "auto":
            engine = self.engine_factory(preference)
            engine.probe()
            return engine
        for kind in ("podman", "docker"):
            try:
                engine = self.engine_factory(kind)
                engine.probe()
                return engine
            except (UserError, OSError, TimeoutError):
                pass
        raise UserError("Start Podman or Docker with Linux containers, then prepare this workspace again.")

    def prepare(self, workspace_id, *, require_assistant=False):
        with self.lock:
            record = self.get(workspace_id)
            self.idle(record)
            record.update(status="preparing", message="Preparing the pinned environment")
            self.persist(record)

            def work(context):
                with self.lock:
                    self.active.add(workspace_id)
                try:
                    if require_assistant and not self.get(workspace_id).get("assistant_enabled"):
                        raise UserError("Assistant access was revoked before this workspace task started.")
                    engine = self.select_engine(record["recipe"]["engine"])
                    context.update(10, "Downloading the base environment")
                    image, profile = engine.prepare(record["recipe"]["template"], context)
                    folder = checked_root(Path(record["folder"]) / "dependencies")
                    folder.mkdir(exist_ok=True)
                    context.update(55, "Verifying pinned dependency files")
                    dependencies = download_dependencies(record["recipe"], folder, context)
                    with self.lock:
                        current = self.get(workspace_id)
                        current.update(image_digest=image, engine=engine.kind, engine_profile=profile,
                                       dependency_files=dependencies, status="ready", message="Ready to run offline")
                        self.persist(current)
                    return {"workspace_id": workspace_id, "project_id": record["project_id"]}
                except BaseException:
                    with self.lock:
                        current = self.get(workspace_id)
                        current.update(status="failed", message="Environment preparation did not complete. Saved files are unchanged.")
                        self.persist(current)
                    raise
                finally:
                    with self.lock:
                        self.active.discard(workspace_id)
            try:
                job = self.jobs.submit("sandbox-prepare", "Preparing " + record["name"], work,
                                       project_id=record["project_id"], lane="download", payload={"workspace_id": workspace_id})
                current = self.get(workspace_id)
                current["job_id"] = job["id"]
                self.persist(current)
                return job
            except BaseException:
                record.update(status="failed", message="The preparation task could not be queued.")
                self.persist(record)
                raise

    def execute(self, workspace_id, request: RunRequest, context=None, *, require_assistant=False):
        if context is not None:
            return self._execute(workspace_id, request, context, require_assistant=require_assistant)
        with self.lock:
            record = self.get(workspace_id)
            self.idle(record)
            if not record.get("image_digest"):
                raise UserError("Prepare this workspace's environment before running a command.")
            # Queued state closes the edit/duplicate-run window before the worker enters.
            record.update(status="running", message="Waiting to run", job_id=None)
            self.persist(record)
            try:
                job = self.jobs.submit("sandbox-run", "Running in " + record["name"],
                    lambda context: self._execute(workspace_id, request, context, queued=True, require_assistant=require_assistant),
                    project_id=record["project_id"], lane="container",
                    payload={"workspace_id": workspace_id, "argv": request.argv})
                current = self.get(workspace_id)
                current["job_id"] = job["id"]
                self.persist(current)
                return job
            except BaseException:
                record.update(status="failed", message="The command could not be queued.")
                self.persist(record)
                raise

    def _execute(self, workspace_id, request, context, queued=False, mcp=None, require_assistant=False):
        with self.lock:
            record = self.get(workspace_id)
            if require_assistant and not record.get("assistant_enabled"):
                raise UserError("Assistant access was revoked before this workspace task started.")
            if not queued:
                self.idle(record)
            if workspace_id in self.active:
                raise UserError("A command is already running in this workspace.")
            if not record.get("image_digest"):
                raise UserError("Prepare this workspace before running a command.")
            self.active.add(workspace_id)
            operation_id = uid()
            name = f"servus-{self.owner_id[:10]}-{operation_id[:16]}"
            timeout = min(request.timeout_seconds or record["recipe"]["timeout_seconds"], record["recipe"]["timeout_seconds"])
            operation = {"id": operation_id, "workspace_id": workspace_id, "project_id": record["project_id"],
                         "created_at": now(), "status": "dispatched", "argv": request.argv,
                         "container_name": name, "image_digest": record["image_digest"], "engine": record["engine"],
                         "input_snapshot": record["current_snapshot"], "job_id": context.record["id"]}
            record.update(status="running", container_name=name, last_run_id=operation_id, job_id=context.record["id"], message="Running offline in the isolated workspace")
            self.store.put("sandbox_run", operation)
            self.persist(record)
        failure = None
        try:
            dependencies = []
            for item in record.get("dependency_files", []):
                path = checked_root(Path(record["folder"]) / "dependencies" / item["sha256"])
                body = path.read_bytes()
                if digest(body) != item["sha256"]:
                    raise UserError("A dependency changed. Prepare the environment again.")
                dependencies.append({"filename": item["filename"], "content": base64.b64encode(body).decode()})
            payload = {"files": encode_files(self.files(record)), "dependencies": dependencies,
                       "argv": request.argv, "timeout": timeout}
            if mcp:
                payload["mcp"] = mcp
            context.update(15, "Running in the isolated workspace")
            result = self.engine_factory(record["engine"]).execute(record, operation, payload, context)
            files = decode_files(result.get("files"))
            with self.lock:
                current = self.get(workspace_id)
                self.save_snapshot(current, files)
                current.update(status="ready", container_name=None, message="Command finished; files saved")
                operation.update(status="completed", exit_code=result["exit_code"], stdout=sanitized_log(result.get("stdout", "")),
                                 timed_out=bool(result.get("timed_out")), output_limited=bool(result.get("output_limited")),
                                 output_snapshot=current["current_snapshot"], files=current["files"], finished_at=now())
                self.store.persist("sandbox_run", operation, Path(record["folder"]) / "runs" / (operation_id + ".json"))
                self.persist(current)
            return {"workspace_id": workspace_id, "project_id": record["project_id"], "run_id": operation_id,
                    "exit_code": result["exit_code"], "content": operation["stdout"], "files": current["files"],
                    **({"mcp_result": result["mcp_result"]} if "mcp_result" in result else {})}
        except BaseException as exc:
            failure = "cancelled" if isinstance(exc, Cancelled) else "outcome_unknown" if isinstance(exc, OutcomeUnknown) else "failed"
            with self.lock:
                current = self.get(workspace_id)
                # Removal may fail when the daemon is offline; preserve identity for reconciliation.
                try:
                    engine = self.engine_factory(record["engine"])
                    engine.remove(name, self.owner_id, workspace_id)
                    current["container_name"] = None
                except (UserError, OSError, TimeoutError):
                    failure = "outcome_unknown"
                current.update(status=failure, message="The command did not finish with a saved snapshot. The previous saved files remain available.")
                operation.update(status=failure, finished_at=now(), error=current["message"])
                self.store.put("sandbox_run", operation)
                self.persist(current)
            if failure == "outcome_unknown" and not isinstance(exc, OutcomeUnknown):
                raise OutcomeUnknown("The engine could not confirm that the workspace stopped. Reconcile its container before starting new work.") from exc
            raise
        finally:
            with self.lock:
                self.active.discard(workspace_id)

    def stop(self, workspace_id):
        with self.lock:
            record = self.get(workspace_id)
            if record.get("job_id"):
                self.jobs.cancel(record["job_id"])
            if record.get("container_name") and workspace_id not in self.active:
                self.engine_factory(record["engine"]).remove(record["container_name"], self.owner_id, workspace_id)
                record.update(container_name=None, status="stopped", message="Stopped. The previous saved snapshot is retained.")
                self.persist(record)
            return self.get(workspace_id)

    def runs(self, workspace_id):
        self.get(workspace_id)
        return sorted([row for row in self.store.list("sandbox_run") if row["workspace_id"] == workspace_id], key=lambda row: row["created_at"], reverse=True)[:50]

    def export(self, workspace_id):
        record = self.get(workspace_id)
        output = io.BytesIO()
        with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as archive:
            for name, content in self.files(record).items():
                archive.writestr(name, content)
        return output.getvalue()

    def delete(self, workspace_id, confirmation):
        with self.lock:
            record = self.get(workspace_id)
            self.idle(record)
            if confirmation != record["name"]:
                raise UserError("Type the workspace name to confirm permanent deletion.")
            record.update(status="deleting")
            self.persist(record)
            folder = checked_root(Path(record["folder"]))
            # Only the validated project/workspaces/<owned id> directory is removed.
            if folder.exists():
                shutil.rmtree(folder)
            self.store.remove_records([("sandbox_run", row["id"]) for row in self.store.list("sandbox_run") if row.get("workspace_id") == workspace_id] + [("sandbox", workspace_id)])
            return {"deleted": workspace_id}

    def prepare_backup(self):
        if any(row["status"] in ACTIVE | {"unavailable"} or row.get("container_name") for row in self.list()):
            raise UserError("Stop all workspace tasks before backing up. Running scratch is not a saved snapshot.")
        return {"workspaces": len(self.list()), "storage": "project snapshots", "complete": True}

    def project_deletion_preview(self, project_id):
        records = self.list(project_id)
        if any(row["id"] in self.active or row["status"] in ACTIVE | {"unavailable"} or row.get("container_name") for row in records):
            raise UserError("Stop and reconcile this project's workspace tasks before deleting it.")
        return {"workspace_count": len(records), "workspace_bytes": sum(row.get("bytes", 0) for row in records), "record_kinds": ["sandbox", "sandbox_run"]}

    def delete_project_resources(self, project_id):
        self.project_deletion_preview(project_id)
        # No persistent engine volume: canonical snapshots are inside the reviewed project folder.
        return [(kind, row["id"]) for kind in ("sandbox", "sandbox_run") for row in self.store.list(kind) if row.get("project_id") == project_id]

    def restored_record(self, record, new_folder):
        return {**record, "owner_id": self.owner_id, "folder": str(new_folder), "container_name": None,
                "job_id": None, "status": "stopped", "assistant_enabled": False, "message": "Restored saved files. Prepare the environment on this installation.",
                "image_digest": None, "engine": None}

    def reconcile(self):
        for record in self.list():
            if record["status"] == "unavailable" or record["id"] in self.active:
                continue
            if record.get("job_id") and self.jobs.outcome(record["job_id"])["status"] in {"queued", "running"}:
                continue
            if record["status"] in ACTIVE or record.get("container_name"):
                try:
                    if record.get("container_name"):
                        self.engine_factory(record["engine"]).remove(record["container_name"], self.owner_id, record["id"])
                    record.update(container_name=None, status="interrupted", message="Interrupted. Previous saved files are retained; commands are never replayed automatically.")
                except (UserError, OSError, TimeoutError):
                    record.update(status="outcome_unknown", message="The engine is unavailable. Reconcile before running more work.")
                self.persist(record)

    def close(self):
        for record in self.list():
            if record.get("job_id") and record["status"] in ACTIVE:
                self.jobs.cancel(record["job_id"])

    def workflow_execute(self, config, content, context):
        record = self.get(config["workspace_id"])
        if not record["assistant_enabled"] or record["project_id"] != config.get("project_id"):
            raise UserError("Choose a workspace in this project and enable assistant access before running this step.")
        self.write_file(record["id"], FileWrite(path=config.get("filename", "task.py"), content=content))
        return self.execute(record["id"], RunRequest(argv=config.get("argv", ["python3", "task.py"])), context=context, require_assistant=True)

    def mcp_exchange(self, connection, tool=None, arguments=None):
        workspace_id = connection.get("workspace_id")
        record = self.get(workspace_id)
        if not record["assistant_enabled"]:
            raise UserError("Enable assistant access to this workspace before using its MCP server.")
        argv = [connection["command"], *connection.get("args", [])]
        request = RunRequest(argv=argv)
        with self.lock:
            self.idle(record)
            if not record.get("image_digest"):
                raise UserError("Prepare this workspace before connecting its MCP server.")
            record.update(status="running", message="Waiting for the workspace MCP server", job_id=None)
            self.persist(record)
            try:
                job = self.jobs.submit("sandbox-mcp", "Workspace MCP: " + connection["name"],
                    lambda context: self._execute(workspace_id, request, context, queued=True, require_assistant=True, mcp={"argv": argv, "tool": tool, "arguments": arguments or {}}),
                    project_id=record["project_id"], lane="container", payload={"workspace_id": workspace_id})
                record = self.get(workspace_id)
                record["job_id"] = job["id"]
                self.persist(record)
            except BaseException:
                record.update(status="failed", message="The workspace MCP task could not be queued.")
                self.persist(record)
                raise
        deadline = time.monotonic() + record["recipe"]["timeout_seconds"] + 60
        while time.monotonic() < deadline:
            outcome = self.jobs.outcome(job["id"])
            if outcome["status"] == "completed":
                result = outcome["result"]["mcp_result"]
                return result.get("tools", [])[:100] if tool is None else result
            if outcome["status"] == "outcome_unknown":
                raise OutcomeUnknown("The workspace MCP outcome is unknown. Review its run history before starting another call.")
            if outcome["status"] not in {"queued", "running"}:
                raise UserError("Workspace MCP did not finish. Check the workspace run history.")
            time.sleep(0.1)
        self.jobs.cancel(job["id"])
        raise OutcomeUnknown("Workspace MCP exceeded its wait limit. A stop was requested; check its run history before starting another call.")
