"""Durable first-run download, real reply check and completion state."""

import shutil
import time

from servus.core.config import UserError
from servus.core.identity import now
from servus.core.model_execution import ContextOptions
from servus.modules.assistant.session import wait_job
from servus.modules.chat.schemas import HubModel
from servus.modules.onboarding.starters import starter

ACTIVE = {"queued", "running", "reconciling"}


class Onboarding:
    def __init__(self, store, jobs, hardware, models, engine, extensions):
        self.store, self.jobs, self.hardware = store, jobs, hardware
        self.models, self.engine, self.extensions = models, engine, extensions

    def state(self):
        saved = next((r for r in self.store.list("settings") if r["id"] == "onboarding"), {})
        profile = self.hardware.profile()
        model = next((m for m in self.store.list("text_model") if m["id"] == saved.get("model_id")), None)
        job = self.jobs.outcome(saved.get("job_id")) if saved.get("job_id") else None
        return {
            "desktop": self.store.settings.desktop,
            "completed": bool(saved.get("completed")),
            "needs_setup": self.store.settings.desktop
            and not saved.get("completed")
            and (bool(saved) or not self.store.list("text_model")),
            "recommended": starter(profile),
            "smaller": starter(profile, small=True),
            "data_dir": str(self.store.settings.data_dir),
            "projects_dir": str(self.store.settings.projects_dir),
            "free_bytes": shutil.disk_usage(self.store.settings.data_dir).free,
            "ram_bytes": profile["ram_total"],
            "gpu": profile["gpu"],
            "model_id": model["id"] if model else None,
            "job": job,
        }

    def start(self, small=False):
        with self.jobs.lock:
            active = next(
                (j for j in self.store.list("job") if j["kind"] == "onboarding" and j["status"] in ACTIVE),
                None,
            )
            if active:
                return active
            selected = starter(self.hardware.profile(), small)
            if (
                shutil.disk_usage(self.store.settings.data_dir).free
                < selected["size_bytes"] * 2 + 3 * 1024**3
            ):
                raise UserError(
                    "There is not enough free space for this model and its runtime. Free some space or choose the smaller download."
                )
            job = self.jobs.submit(
                "onboarding",
                "Setting up your first chat",
                lambda context: self.run(selected, context),
                payload={"starter": selected},
                lane="assistant",
            )
            self.store.put(
                "settings", {"id": "onboarding", "completed": False, "job_id": job["id"], "started_at": now()}
            )
            return job

    def run(self, selected, context):
        deadline = time.monotonic() + 7200
        model = next(
            (
                m
                for m in self.store.list("text_model")
                if m.get("repo") == selected["repo"]
                and m.get("filename", selected["filename"]) == selected["filename"]
            ),
            None,
        )
        if model is None:
            with self.jobs.child_scope(context.record["id"]):
                download = self.jobs.submit(
                    "text-download",
                    "Downloading " + selected["name"],
                    lambda child: self.models.import_hub(
                        HubModel(source=selected["source"], filename=selected["filename"]), child
                    ),
                    lane="download",
                )
            model = wait_job(download["id"], context, deadline)["result"]
        context.check()
        self.extensions.starter_skill(model["id"])
        settings = {
            **ContextOptions().model_dump(),
            "context_window": 4096,
            "max_tokens": 64,
            "temperature": 0.2,
        }
        snapshot = {
            "system_prompt": "You are Servus, a helpful local assistant.",
            "content": "Say hello in one short sentence.",
            "turns": [],
            "sources": [],
            "auto_compact": True,
        }
        context.update(85, "Checking that your model can reply", setup_phase="checking")
        with self.jobs.child_scope(context.record["id"]):
            check = self.jobs.submit(
                "text",
                "Checking your first model",
                lambda child: self.engine.reply(model, snapshot, settings, child, lambda *_: None),
                lane="compute",
            )
        result = wait_job(check["id"], context, deadline)["result"]
        if not result.get("content", "").strip():
            raise UserError(
                "The model loaded but did not produce a reply. Retry setup or choose the smaller model."
            )
        self.store.put(
            "settings",
            {
                "id": "onboarding",
                "completed": True,
                "model_id": model["id"],
                "job_id": context.record["id"],
                "completed_at": now(),
            },
        )
        return {"model_id": model["id"], "name": model["name"], "checked": True}

    def complete(self):
        with self.jobs.lock:
            if any(j["kind"] == "onboarding" and j["status"] in ACTIVE for j in self.store.list("job")):
                raise UserError("Finish or cancel setup first.")
            saved = next((r for r in self.store.list("settings") if r["id"] == "onboarding"), {})
            self.store.put(
                "settings", {**saved, "id": "onboarding", "completed": True, "completed_at": now()}
            )
        return {"completed": True}
