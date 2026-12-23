"""Remove an installed picture model: free its download, keep files that belong to the person."""

import shutil
from pathlib import Path

from servus.core.config import UserError
from servus.modules.chat.model_removal import ACTIVE, disk_size, linked, mentions

BUSY = "This model is making a picture, training or downloading. Wait for it to finish or stop it first."


class ImageModelRemoval:
    def __init__(self, store, jobs, library, engine, memory_status=None):
        self.store, self.jobs, self.library = store, jobs, library
        self.engine, self.memory_status = engine, memory_status

    def owned_files(self, model):
        """What Servus downloaded for this model alone. A file added from disk is never deleted."""
        if model.get("source") != "huggingface" or not model.get("path"):
            return []
        root, path = Path(self.library.root), Path(model["path"])
        try:
            parts = path.relative_to(root).parts
        except ValueError:
            return []
        if not parts or ".." in parts:
            return []
        current = root
        try:
            for part in parts:
                current = current / part
                # Never delete through a shortcut, junction or symlink: its target is not ours.
                if current.exists() and linked(current):
                    return []
        except OSError:
            return []
        folder = root / parts[0]
        shared = any(
            other["id"] != model["id"] and other.get("path") and Path(other["path"]).is_relative_to(folder)
            for other in self.store.list("model")
        )
        return [path] if shared else [folder]

    def plan(self, model_id):
        model = self.store.get("model", model_id)
        if self.jobs.maintenance or self.jobs.closing:
            raise UserError("Wait for storage maintenance to finish before removing a model.")
        for job in self.store.list("job"):
            payload = job.get("payload") or {}
            source = str((payload.get("request") or {}).get("source", ""))
            downloading = job.get("kind") == "download" and model.get("repo") and model["repo"] in source
            if job["status"] in ACTIVE and (downloading or mentions(payload, model_id)):
                raise UserError(BUSY)
        files = self.owned_files(model)
        return (
            model,
            files,
            {
                "id": model_id,
                "name": model["name"],
                "deletes_files": bool(files),
                "freed_bytes": sum(disk_size(path) for path in files if path.exists()),
                "kept_path": None if files else model.get("path"),
            },
        )

    def preview(self, model_id):
        with self.jobs.lock:
            return self.plan(model_id)[2]

    def remove(self, model_id):
        with self.jobs.lock:
            _, files, summary = self.plan(model_id)
            status = self.memory_status() if self.memory_status else {}
            if status.get("loaded_id") == model_id:
                if status.get("busy"):
                    raise UserError(BUSY)
                # Windows cannot delete a file that is still open.
                self.engine.unload()
            try:
                for path in files:
                    if path.is_dir():
                        shutil.rmtree(path)
                    else:
                        path.unlink(missing_ok=True)
            except OSError as exc:
                raise UserError(
                    "Some of this model's files could not be removed. Close other programs that may be using it and try again."
                ) from exc
            self.store.remove_records([("model", model_id)])
            return {**summary, "removed": True}
