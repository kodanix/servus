"""Pure schedule arithmetic. Missed occurrences coalesce; never replay a backlog."""

import hashlib
import logging
import threading
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from servus.core.config import UserError
from servus.core.identity import now

logger = logging.getLogger(__name__)


def parse_time(value):
    return datetime.fromisoformat(value).astimezone(UTC)


def next_due(schedule, after):
    after = after.astimezone(UTC)
    if schedule["mode"] == "interval":
        return after + timedelta(minutes=schedule["interval_minutes"])
    if schedule["mode"] == "watch":
        return after + timedelta(seconds=30)
    zone = ZoneInfo(schedule["timezone"])
    local = after.astimezone(zone)
    hour, minute = map(int, schedule["local_time"].split(":"))
    for days in (0, 1, 2):
        date = local.date() + timedelta(days=days)
        candidate = datetime(date.year, date.month, date.day, hour, minute, tzinfo=zone, fold=0).astimezone(
            UTC
        )
        if candidate > after:
            return candidate
    raise ValueError("Could not calculate the next daily occurrence")


class Scheduler:
    """Runs only inside Servus; a durable occurrence claim prevents restart replay."""

    def __init__(self, tasks):
        self.tasks = tasks
        self.stop = threading.Event()
        self.thread = None

    def start(self):
        if self.thread and self.thread.is_alive():
            return
        self.stop.clear()
        self.thread = threading.Thread(target=self._loop, name="servus-task-schedule", daemon=True)
        self.thread.start()

    def close(self):
        self.stop.set()
        if self.thread:
            self.thread.join(timeout=3)

    def _loop(self):
        while not self.stop.wait(5):
            try:
                self.tick()
            except Exception:
                logger.exception("Task scheduler tick failed")

    def _watch_ready(self, task, stamp):
        combined = hashlib.sha256()
        for source in task["input_sources"]:
            if source["kind"] == "folder":
                _, fingerprint = self.tasks.folders.snapshot(
                    source["source_id"], task["project_id"], source["max_items"]
                )
                combined.update(fingerprint.encode("ascii"))
        fingerprint = combined.hexdigest()
        if not task.get("watch_fingerprint"):
            task["watch_fingerprint"] = fingerprint
            return False
        if fingerprint == task["watch_fingerprint"]:
            task.pop("watch_pending", None)
            return False
        if task.get("watch_pending") != fingerprint:
            task.update(watch_pending=fingerprint, watch_changed_at=stamp.isoformat())
            return False
        if (stamp - parse_time(task["watch_changed_at"])).total_seconds() < 10:
            return False
        task.update(watch_fingerprint=fingerprint, watch_pending=None)
        return True

    def tick(self, stamp=None):
        stamp = stamp or datetime.now(UTC)
        if self.tasks.jobs.closing or not self.tasks.jobs.ready or self.tasks.jobs.maintenance:
            return
        for original in self.tasks.list():
            if self.stop.is_set():
                break
            with self.tasks.jobs.lock, self.tasks.store.transaction(flush=True):
                task = self.tasks.get(original["id"])
                schedule, due = task["schedule"], task.get("next_due_at")
                if not task.get("enabled") or not schedule["enabled"] or not due or parse_time(due) > stamp:
                    continue
                task["next_due_at"] = next_due(schedule, stamp).isoformat()
                occurrence_id = hashlib.sha256(f"{task['id']}:{due}".encode()).hexdigest()
                claimed = any(row["id"] == occurrence_id for row in self.tasks.store.list("task_occurrence"))
                try:
                    ready = schedule["mode"] != "watch" or self._watch_ready(task, stamp)
                    self.tasks._persist("task", task)
                    if claimed or not ready:
                        continue
                    occurrence = {
                        "id": occurrence_id,
                        "task_id": task["id"],
                        "project_id": task["project_id"],
                        "due_at": due,
                        "claimed_at": now(),
                        "status": "claimed",
                    }
                    self.tasks.store.put("task_occurrence", occurrence)
                    if any(run["status"] in {"queued", "running"} for run in self.tasks.runs(task["id"])):
                        occurrence.update(status="skipped", reason="Previous run is still active")
                    else:
                        run = self.tasks.run(task["id"], occurrence=occurrence_id)
                        occurrence.update(status="dispatched", run_id=run["id"])
                    self.tasks.store.put("task_occurrence", occurrence)
                except UserError as exc:
                    task.update(last_schedule_error=str(exc), updated_at=now())
                    self.tasks._persist("task", task)
