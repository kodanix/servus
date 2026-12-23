"""Confirmed chat removal with durable folder cleanup and reference repair."""

import hashlib
import json
from pathlib import Path

from servus.core.config import UserError
from servus.core.identity import now
from servus.core.ports import FileDeletion
from servus.infrastructure.persistence.file_intents import validate_delete

ACTIVE = {"queued", "running", "reconciling"}


class ChatDeletion:
    def __init__(self, chats):
        self.chats, self.store, self.jobs = chats, chats.store, chats.jobs
        self.pictures = None  # Deletes pictures of a project; connected by the application.

    def folder(self, chat):
        path = Path(chat["folder"])
        expected = self.store.settings.data_dir / "chats" / chat["id"]
        if path != expected:
            raise UserError("The chat folder is outside its owned location. Nothing was deleted.")
        validate_delete(path, "chat-folder", self.store.settings.data_dir)
        if path.exists():
            try:
                saved = json.loads((path / "chat.json").read_text(encoding="utf-8"))
                if saved["id"] != chat["id"] or Path(saved["folder"]) != path:
                    raise ValueError()
            except (OSError, ValueError, KeyError) as exc:
                raise UserError("The chat folder could not be verified. Nothing was deleted.") from exc
        for kind in ("model", "text_model"):
            for model in self.store.list(kind):
                if model.get("path"):
                    model_path = Path(model["path"]).resolve()
                    if model_path.is_relative_to(path) or path.is_relative_to(model_path):
                        raise UserError(
                            "A registered model overlaps this chat folder. Move it to the shared library first."
                        )
        return path

    def owned_jobs(self, chat_id):
        jobs = self.store.list("job")
        owned = {job["id"] for job in jobs if (job.get("payload") or {}).get("chat_id") == chat_id}
        for message in self.store.get("chat", chat_id)["messages"]:
            if message.get("job_id"):
                owned.add(message["job_id"])
        while True:
            children = {job["id"] for job in jobs if job.get("parent_job_id") in owned}
            if children <= owned:
                break
            owned |= children
        # An in-flight reply using this chat as a reference must finish first.
        for job in jobs:
            sources = ((job.get("payload") or {}).get("snapshot") or {}).get("sources", [])
            if job["status"] in ACTIVE and (
                job["id"] in owned or any(s.get("id") == chat_id for s in sources)
            ):
                raise UserError("Stop or wait for tasks using this chat before deleting it.")
        events = [e for e in self.store.list("tool_event") if e.get("actor", {}).get("chat_id") == chat_id]
        return owned, events

    def belongings(self, chat):
        """Files and pictures that were made or added here and that no other chat shows."""
        others = {
            other["id"]: json.dumps(other.get("messages", []), default=str)
            for other in self.store.list("chat")
            if other["id"] != chat["id"]
        }

        def elsewhere(identity):
            return next((other for other, text in others.items() if identity in text), None)

        files, shared = [], []
        for record in self.store.list("file"):
            if record.get("chat_id") == chat["id"]:
                user = elsewhere(record["id"])
                (shared if user else files).append((record, user))
        made = {
            identity
            for message in chat["messages"]
            for action in message.get("actions") or []
            if action.get("tool") == "create_image" and isinstance(action.get("result"), dict)
            for identity in action["result"].get("images") or []
        }
        pictures = [
            row for row in self.store.list("output") if row["id"] in made and not elsewhere(row["id"])
        ]
        return [record for record, _ in files], shared, pictures

    def delete_belongings(self, chat, wanted):
        files, shared, pictures = self.belongings(chat)
        # A file another chat still shows belongs to that chat from now on.
        for record, user in shared:
            self.store.put("file", {**record, "chat_id": user})
        if not wanted:
            for record in files:
                self.store.put("file", {**record, "chat_id": None})
            return
        if self.pictures:
            for project_id in {row["project_id"] for row in pictures}:
                self.pictures(project_id, [row["id"] for row in pictures if row["project_id"] == project_id])
        for record in files:
            self.chats.files.delete(record["id"])

    def preview(self, chat_id):
        with self.jobs.lock, self.store.lock:
            chat = self.store.get("chat", chat_id)
            path = self.folder(chat)
            jobs, _ = self.owned_jobs(chat_id)
            files, _, pictures = self.belongings(chat)
            return {
                "id": chat_id,
                "title": chat["title"],
                "folder": str(path),
                "messages": len(chat["messages"]),
                "attachments": sum(a.get("chat_id") == chat_id for a in self.store.list("chat_attachment")),
                "tasks": len(jobs),
                "files": len(files),
                "pictures": len(pictures),
                "referencing_chats": sum(
                    chat_id in c.get("context_chat_ids", []) for c in self.store.list("chat")
                ),
            }

    def delete(self, chat_id, confirmation, files=False):
        with self.jobs.lock, self.store.lock:
            if self.jobs.maintenance or self.jobs.closing:
                raise UserError("Wait for storage maintenance to finish before deleting a chat.")
            chat = self.store.get("chat", chat_id)
            if confirmation != chat["title"]:
                raise UserError("Type the chat's exact name to confirm permanent deletion.")
            path = self.folder(chat)
            jobs, events = self.owned_jobs(chat_id)
            if self.chats.web_access:
                self.chats.web_access.browser.call("chat:" + chat_id, "close")
            self.store.flush_files()
            # First, because a file that is open in another program stops this with a clear message.
            self.delete_belongings(chat, files)
            remove = [("chat", chat_id), *(("job", identity) for identity in jobs)]
            event_ids = {event["id"] for event in events}
            remove += [("tool_event", identity) for identity in event_ids]
            # Older completed idempotency records lack actor metadata. Reconstruct
            # their deterministic keys from the persisted message action log.
            request_ids = set()
            for message in chat["messages"]:
                for action in message.get("actions", []):
                    choice = {"tool": action["tool"], "arguments": action["arguments"]}
                    fingerprint = hashlib.sha256(json.dumps(choice, sort_keys=True).encode()).hexdigest()[:20]
                    key = f"assistant:{chat_id}:{message['id']}:{fingerprint}"
                    request_ids.add(hashlib.sha256(key.encode()).hexdigest())
            for kind in ("chat_attachment", "approval", "tool_request"):
                for row in self.store.list(kind):
                    if (
                        row.get("chat_id") == chat_id
                        or row.get("actor", {}).get("chat_id") == chat_id
                        or row.get("event_id") in event_ids
                        or (kind == "tool_request" and row["id"] in request_ids)
                    ):
                        remove.append((kind, row["id"]))
            entries = []
            for other in self.store.list("chat"):
                if other["id"] == chat_id:
                    continue
                if chat_id in other.get("context_chat_ids", []):
                    other["context_chat_ids"].remove(chat_id)
                    other["updated_at"] = now()
                    entries.append(("chat", other, Path(other["folder"]) / "chat.json"))
            self.store.persist_many(
                entries, remove=remove, delete_files=[FileDeletion(path, "chat-folder")], flush=False
            )
            try:
                self.store.flush_files()
            except (OSError, UserError):
                return {
                    "deleted": True,
                    "cleanup_pending": True,
                    "message": "Chat deleted. Some files are still locked or changed; folder cleanup will retry when Servus restarts.",
                }
            return {"deleted": True, "cleanup_pending": False}
