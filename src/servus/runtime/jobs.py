"""Independent I/O and compute lanes, with durable explicit retry descriptors."""

import logging
import threading
from concurrent.futures import ThreadPoolExecutor, wait
from contextlib import contextmanager

from servus.core.config import Cancelled, OutcomeUnknown, UserError
from servus.core.identity import now, uid
from servus.infrastructure.persistence.store import Store
from servus.runtime.priority_executor import PriorityExecutor

logger = logging.getLogger(__name__)
TERMINAL = {"completed", "failed", "cancelled", "outcome_unknown"}
LANES = {
    "compute": 1,
    "download": 1,
    "maintenance": 1,
    "assistant": 1,
    "provider": 3,
    "container": 2,
    "workflow": 2,
    "preparation": 2,
    "tool": 2,
    "task": 2,
}


class JobContext:
    def __init__(self, manager, record, cancel):
        self.manager = manager
        self.record = record
        self.cancel = cancel

    def check(self):
        if self.cancel.is_set():
            raise Cancelled()

    def update(self, progress: float, message: str, **changes):
        self.check()
        with self.manager.lock:
            self.record.update(progress=max(0, min(100, progress)), message=message, **changes)
            self.manager.store.put("job", self.record)


class Jobs:
    def __init__(self, store: Store, *, recover=True):
        self.store = store
        self.lock = threading.RLock()
        self.pools = {
            lane: PriorityExecutor()
            if lane == "compute"
            else ThreadPoolExecutor(max_workers=count, thread_name_prefix=f"servus-{lane}")
            for lane, count in LANES.items()
        }
        self.pool = self.pools["compute"]
        self.download_pool = self.pools["download"]
        self.maintenance_pool = self.pools["maintenance"]
        self.assistant_pool = self.pools["assistant"]
        self.origin = threading.local()
        self.closing = False
        self.cancellations = {}
        self.before_work = None
        self.retry_handlers = {}
        self.recovery_handlers = {}
        self.futures = {}
        self.drain_callbacks = []
        self.completion_listeners = []
        self.ready = False
        self.maintenance = False
        if recover:
            self.recover()

    def recover(self):
        """Reconcile effects before allowing dispatch; uncertain effects never auto-retry."""
        for job in self.store.list("job"):
            if job["status"] not in TERMINAL:
                original = dict(job)
                handler = self.recovery_handlers.get(job.get("kind"))
                external = job.get("lane") in {"provider", "container", "tool"}
                job.update(status="reconciling", interrupted=True)
                self.store.put("job", job)
                try:
                    result = handler(original) if handler else None
                except Exception:
                    # Adapter exceptions can contain remote content; keep recovery messages generic.
                    result = None
                if result and result.get("status") in TERMINAL:
                    job.update(result)
                elif external and original["status"] != "queued":
                    job.update(
                        status="outcome_unknown",
                        message="Interrupted external work may have finished. Inspect its result before starting another run.",
                    )
                else:
                    job.update(status="failed", message="Interrupted when the app closed. You can try again.")
                job["finished_at"] = now()
                self.store.put("job", job)
        self.ready = True

    @contextmanager
    def child_scope(self, parent_job_id):
        previous = getattr(self.origin, "parent_job_id", None)
        self.origin.parent_job_id = parent_job_id
        try:
            yield
        finally:
            self.origin.parent_job_id = previous

    def submit(self, kind, title, work, project_id=None, *, payload=None, lane=None, priority=None):
        with self.lock:
            if not self.ready:
                raise UserError("Workspace recovery is still in progress. Try again shortly.")
            if self.closing:
                raise UserError("Servus is shutting down. Reopen it before starting new work.")
            if self.maintenance and kind not in {"backup", "restore", "move-library"}:
                raise UserError("Storage maintenance is in progress. Wait for it to finish.")
            lane = lane or (
                "download"
                if kind in {"download", "text-download", "import", "text-import"}
                else "assistant"
                if kind == "assistant"
                else "compute"
            )
            if lane not in self.pools:
                raise UserError("This task requested an unsupported execution lane.")
            parent_job_id = getattr(self.origin, "parent_job_id", None)
            active = [j for j in self.store.list("job") if j["status"] not in TERMINAL]
            if len([j for j in active if j.get("lane", "compute") == lane]) >= (9 if parent_job_id else 8):
                raise UserError("The queue is full. Wait for a job to finish.")
            record = {
                "id": uid(),
                "kind": kind,
                "title": title,
                "project_id": project_id,
                "status": "queued",
                "progress": 0,
                "message": "Waiting to start…",
                "created_at": now(),
                "output_ids": [],
                "parent_job_id": parent_job_id,
                "lane": lane,
                "payload": payload,
                "payload_version": 1,
            }
            self.store.put("job", record)
            cancel = threading.Event()
            self.cancellations[record["id"]] = cancel
            context = JobContext(self, record, cancel)
            options = {}
            if lane == "compute":
                options["priority"] = (
                    priority
                    if priority is not None
                    else (10 if kind in {"text", "assistant-decision"} else 0)
                )
            future = self.pools[lane].submit(self._run, context, work, **options)
            self.futures[future] = record["id"]
            future.add_done_callback(self._finished)
            return dict(record)

    def _finished(self, future):
        with self.lock:
            job_id = self.futures.pop(future, None)
            callbacks = self.drain_callbacks[:] if not self.futures else []
            listeners = list(self.completion_listeners)
            if callbacks:
                self.drain_callbacks.clear()
        for listener in listeners:
            try:
                listener(job_id)
            except Exception:
                logger.exception("Task completion listener failed")
        for callback in callbacks:
            callback()

    def when_drained(self, callback):
        """Defer persistence close if a bounded shutdown still has cooperative work."""
        with self.lock:
            if self.futures:
                self.drain_callbacks.append(callback)
                return
        callback()

    def _run(self, context, work):
        record = context.record
        try:
            context.check()
            context.update(0, "Starting…", status="running", started_at=now())
            if self.before_work and record["lane"] == "compute":
                self.before_work(record["kind"])
            result = work(context)
            context.check()
            record.update(status="completed", progress=100, message="Done", result=result)
        except Cancelled:
            message = (
                "Stopped. Partial text is kept."
                if record["kind"] in {"text", "assistant"}
                else "Stopped. Completed files are kept."
            )
            record.update(status="cancelled", message=message)
        except OutcomeUnknown as exc:
            record.update(status="outcome_unknown", message=str(exc))
        except UserError as exc:
            record.update(status="failed", message=str(exc))
        except Exception:
            logger.exception("Job %s failed", record["id"])
            record.update(
                status="failed",
                message="Something went wrong. See data/servus.log for details, then try again.",
            )
        finally:
            record["finished_at"] = now()
            with self.lock:
                self.store.put("job", record)
                self.cancellations.pop(record["id"], None)
                if record.get("lane") == "maintenance":
                    self.maintenance = False

    def cancel(self, job_id):
        with self.lock:
            job = self.store.get("job", job_id)
            descendants = {job_id}
            records = self.store.list("job")
            while True:
                children = {row["id"] for row in records if row.get("parent_job_id") in descendants}
                if children <= descendants:
                    break
                descendants.update(children)
            for identity in descendants:
                if identity in self.cancellations:
                    self.cancellations[identity].set()
            return job

    def retry(self, job_id, token=None):
        with self.lock:
            job = self.store.get("job", job_id)
            if job["status"] not in {"failed", "cancelled"}:
                raise UserError("Only a failed or stopped task can be retried.")
            if job.get("retry_job_id"):
                previous = self.store.get("job", job["retry_job_id"])
                if previous["status"] not in TERMINAL:
                    return previous
            handler = self.retry_handlers.get(job["kind"])
            if not handler or not job.get("payload") or job.get("payload_version") != 1:
                raise UserError("This older task has no saved inputs. Start it again from its page.")
            result = handler(job["payload"], token)
            job["retry_job_id"] = result["id"]
            self.store.put("job", job)
            return result

    def outcome(self, job_id):
        if job_id:
            try:
                return self.store.get("job", job_id)
            except UserError:
                pass
        return {
            "status": "failed",
            "message": "Interrupted before the task was queued. Retry the message or start a new run with its saved settings.",
        }

    def close(self, timeout=8):
        with self.lock:
            self.closing = True
            for cancel in self.cancellations.values():
                cancel.set()
            futures = list(self.futures)
        _, pending = wait(futures, timeout=timeout)
        for pool in self.pools.values():
            pool.shutdown(wait=False, cancel_futures=False)
        if pending:
            with self.lock:
                for future in pending:
                    job_id = self.futures.get(future)
                    if job_id:
                        record = self.store.get("job", job_id)
                        record.update(interrupted=True, shutdown_pending=True)
                        self.store.put("job", record)
        return not pending

    def list(self, limit=40, *, include_retry=False):
        records = sorted(self.store.list("job"), key=lambda j: j.get("created_at", ""), reverse=True)[:limit]
        if include_retry:
            return [
                {
                    **j,
                    "can_retry": j["kind"] in self.retry_handlers
                    and bool(j.get("payload"))
                    and j["status"] in {"failed", "cancelled"},
                }
                for j in records
            ]
        return records

    def dismiss(self, job_id):
        with self.lock, self.store.transaction():
            job = self.store.get("job", job_id)
            if job["status"] not in TERMINAL:
                raise UserError("A running job cannot be dismissed. Cancel it first.")
            job["dismissed"] = True
            return self.store.put("job", job)

    def open_result(self, job_id):
        from pathlib import Path

        from servus.infrastructure.desktop.paths import open_folder

        job = self.store.get("job", job_id)
        result = job.get("result") or {}
        if not isinstance(result, dict) or not result.get("path"):
            raise UserError("This task has no filesystem result.")
        path = Path(result["path"])
        folder = path if path.is_dir() else path.parent
        if not folder.is_dir():
            raise UserError("The result folder has moved or is unavailable.")
        open_folder(folder)
        return {"opened": True}
