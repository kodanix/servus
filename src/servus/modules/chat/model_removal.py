"""Remove an installed chat model: free its download, keep the person's own files, repair chats.

Only files Servus itself placed in the managed chat-model folder are deleted. A model added
from "Local file or folder" is used where it lies, so it is only taken off the list.
"""

import os
import shutil
import stat
from pathlib import Path

from servus.core.config import UserError
from servus.core.model_execution import model_reference

ACTIVE = {"queued", "running", "reconciling"}
IMPORTS = {"text-download", "text-import"}
# These keep pointing at the removed model and ask for another one when they next run.
OTHER_USES = ("agent", "task", "workflow")


def linked(path):
    info = path.lstat()
    return stat.S_ISLNK(info.st_mode) or bool(
        getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
    )


def mentions(value, model_id):
    """True when a saved task names this model anywhere in its details."""
    if isinstance(value, dict):
        return any(mentions(item, model_id) for item in value.values())
    if isinstance(value, list):
        return any(mentions(item, model_id) for item in value)
    return value == model_id


def disk_size(path):
    if path.is_file():
        return path.stat().st_size
    total = 0
    for folder, _, files in os.walk(path, followlinks=False):
        for name in files:
            item = Path(folder) / name
            if not linked(item):
                total += item.stat().st_size
    return total


class ChatModelRemoval:
    def __init__(self, chats, text_models):
        self.chats, self.store, self.jobs = chats, chats.store, chats.jobs
        self.text_models = text_models

    def owned_path(self, model):
        """The file or folder Servus downloaded for this model, or None when it is used in place."""
        if not model.get("path"):
            return None
        path, root = Path(model["path"]), Path(self.text_models.root)
        try:
            parts = path.relative_to(root).parts
        except ValueError:
            return None
        if not parts or ".." in parts or not path.is_absolute():
            return None
        # Servus creates one folder per download, and "preserved-" folders when it rescues a
        # model from a deleted project. Anything else in the folder was put there by the person.
        if model.get("source") != "huggingface" and not parts[0].startswith("preserved-"):
            return None
        try:
            # Never delete through a shortcut, junction or symlink: its target is not ours.
            current = root
            if linked(root):
                return None
            for part in parts:
                current = current / part
                if current.exists() and linked(current):
                    return None
            if path.resolve() != root.resolve().joinpath(*parts):
                return None
        except OSError:
            return None
        return path

    def blockers(self, model):
        if self.jobs.maintenance or self.jobs.closing:
            raise UserError("Wait for storage maintenance to finish before removing a model.")
        chats = {chat["id"] for chat in self.store.list("chat") if chat.get("model_id") == model["id"]}
        for job in self.store.list("job"):
            if job["status"] not in ACTIVE:
                continue
            payload = job.get("payload") or {}
            if job.get("kind") in IMPORTS:
                request = payload.get("request") or {}
                same_download = (
                    model.get("repo")
                    and model["repo"] in str(request.get("source", ""))
                    and request.get("filename") in {None, model.get("filename")}
                )
                same_file = request.get("path") and model.get("path") in {
                    request["path"],
                    str(Path(str(request["path"]).strip().strip('"')).expanduser()),
                }
                if same_download or same_file:
                    raise UserError(
                        "This model is still being downloaded. Wait for it to finish or stop the download first."
                    )
            elif mentions(payload, model["id"]) or (
                job.get("kind") == "chat-model-load" and payload.get("chat_id") in chats
            ):
                raise UserError(
                    "This model is busy with a reply or a task. Wait for it to finish or stop it first."
                )
        if any(
            run.get("model_id") == model["id"] and run.get("status") in ACTIVE
            for run in self.store.list("agent_run")
        ):
            raise UserError(
                "This model is busy with a reply or a task. Wait for it to finish or stop it first."
            )

    def loaded(self, model):
        status = self.chats.memory_status() if self.chats.memory_status else {}
        if status.get("loaded_id") != model["id"]:
            return False
        if status.get("busy"):
            raise UserError(
                "This model is busy with a reply or a task. Wait for it to finish or stop it first."
            )
        return True

    def replacement(self, model_id):
        return self.chats.preferred_model(exclude=model_id)

    def plan(self, model_id):
        model = self.store.get("text_model", model_id)
        self.blockers(model)
        loaded = self.loaded(model)
        path = self.owned_path(model)
        try:
            size = disk_size(path) if path and path.exists() else 0
        except OSError:
            size = model.get("size_bytes") or 0
        replacement = self.replacement(model_id)
        uses = [
            record
            for kind in OTHER_USES
            for record in self.store.list(kind)
            if mentions(record, model_id)
        ]
        summary = {
            "id": model_id,
            "name": model["name"],
            "deletes_files": bool(path),
            "freed_bytes": size,
            "kept_path": None if path else model.get("path"),
            "loaded": loaded,
            "chats": sum(chat.get("model_id") == model_id for chat in self.store.list("chat")),
            "profiles": sum(p.get("model_id") == model_id for p in self.store.list("profile")),
            "other_uses": len(uses),
            "replacement": {"id": replacement["id"], "name": replacement["name"]} if replacement else None,
        }
        return model, path, replacement, summary

    def preview(self, model_id):
        with self.jobs.lock:
            return self.plan(model_id)[3]

    def delete_files(self, model, path):
        """Remove exactly this model's download, then any folder that removal left empty."""
        root = Path(self.text_models.root)
        try:
            if path.is_dir():
                shutil.rmtree(path)
            else:
                path.unlink(missing_ok=True)
                path.with_suffix(path.suffix + ".part").unlink(missing_ok=True)
        except OSError as exc:
            raise UserError(
                "Some of this model's files could not be removed. Close other programs that may be using it and try again."
            ) from exc
        folder = path.parent
        while folder != root and folder.is_relative_to(root):
            try:
                folder.rmdir()  # Only succeeds when empty, so other models and files stay.
            except OSError:
                break
            folder = folder.parent

    def limits(self, model):
        try:
            return self.chats.model_limits(model)
        except (UserError, OSError):
            # An unreadable replacement must not stop the removal; use sizes every model accepts.
            return 512, 2048

    def retarget(self, record, replacement, allowed, limits):
        """Point a chat or profile at another installed model and keep its settings valid."""
        if not replacement:
            record.update(model_id=None, model_ref=None)
            return record
        max_output, max_context = limits
        record.update(model_id=replacement["id"], model_ref=model_reference(replacement["id"]))
        record["context_window"] = max(1024, min(record.get("context_window", 4096), max_context))
        ceiling = max_output
        if record.get("context_mode", "auto") == "manual":
            ceiling = min(ceiling, record["context_window"] - 256)
        record["max_tokens"] = max(32, min(record.get("max_tokens", 512), ceiling))
        # Skills and tools are granted per model; a permission is never carried to another model.
        for field in ("skill_ids", "mcp_tools"):
            if record.get(field):
                record[field] = [item for item in record[field] if item in allowed[field]]
        return record

    def remove(self, model_id):
        with self.jobs.lock:
            self.store.flush_files()
            model, path, replacement, summary = self.plan(model_id)
            focus = self.chats.residency.status() if self.chats.residency else None
            if summary["loaded"]:
                # Windows cannot delete a file that the chat engine still has open.
                self.chats.engine.unload()
            if self.chats.residency and (summary["loaded"] or (focus or {}).get("model_id") == model_id):
                self.chats.residency.pause()
            # Everything that can refuse has run by now; deleting files comes last of the checks.
            limits = self.limits(replacement) if replacement else None
            # Skills and tools the replacement is already allowed to use, read before anything changes.
            allowed = {"skill_ids": set(), "mcp_tools": set()}
            if replacement and self.chats.extensions:
                allowed["skill_ids"] = {
                    skill["id"]
                    for skill in self.store.list("skill")
                    if skill.get("enabled") and replacement["id"] in skill.get("model_ids", [])
                }
                allowed["mcp_tools"] = {
                    tool["connection_id"] + ":" + tool["name"]
                    for tool in self.chats.extensions.available(replacement["id"])
                }
            if path:
                self.delete_files(model, path)
            if self.chats.extensions:
                self.chats.extensions.forget_model(model_id)
            entries = [
                ("chat", self.retarget(chat, replacement, allowed, limits), Path(chat["folder"]) / "chat.json")
                for chat in self.store.list("chat")
                if chat.get("model_id") == model_id
            ]
            if replacement:
                # A profile always names a model, so without a replacement it is kept as it is
                # and asks for a model the next time it is used.
                entries += [
                    (
                        "profile",
                        self.retarget(profile, replacement, allowed, limits),
                        self.store.settings.data_dir / "profiles" / f"{profile['id']}.json",
                    )
                    for profile in self.store.list("profile")
                    if profile.get("model_id") == model_id
                ]
            self.store.persist_many(entries, remove=[("text_model", model_id)])
            return {**summary, "removed": True, "loaded": False}
