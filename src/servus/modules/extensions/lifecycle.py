"""Local extension ownership and synchronized lifecycle operations."""

import json
import re
from contextlib import contextmanager
from functools import wraps
from pathlib import Path

from servus.core.config import UserError
from servus.core.identity import now
from servus.modules.extensions.schemas import Connection
from servus.modules.projects.deletion import linked


def locked(method):
    @wraps(method)
    def wrapper(self, *args, **kwargs):
        with self.lock:
            return method(self, *args, **kwargs)

    return wrapper


class ExtensionLifecycle:
    @contextmanager
    def operation(self, connection_id):
        with self.lock:
            record = self.store.get("mcp_connection", connection_id)
            self.active[connection_id] = self.active.get(connection_id, 0) + 1
        try:
            yield record
        finally:
            with self.lock:
                self.active[connection_id] -= 1
                if not self.active[connection_id]:
                    del self.active[connection_id]

    @staticmethod
    def record_kind(kind):
        if kind not in {"skills", "connections"}:
            raise UserError("Choose skills or connections.")
        return "skill" if kind == "skills" else "mcp_connection"

    def revoke_approvals(self, connection_id):
        for approval in self.store.list("extension_approval"):
            if approval["connection_id"] == connection_id and approval["status"] == "pending":
                approval.update(status="revoked", finished_at=now())
                self.store.put("extension_approval", approval)

    @locked
    def set_enabled(self, kind, item_id, enabled):
        record_kind = self.record_kind(kind)
        record = self.store.get(record_kind, item_id)
        record.update(enabled=enabled, updated_at=now())
        files = self.owned_files(kind, record)
        target = files[1] if kind == "skills" else files[0]
        if target.parent.exists():
            self.store.persist_documents(
                record_kind, record, [(target, {k: v for k, v in record.items() if k != "content"})]
            )
        else:
            self.store.put(record_kind, record)
        if kind == "connections" and not enabled:
            self.revoke_approvals(item_id)
        return record

    def owned_files(self, kind, record):
        """Derive exact owned files; never trust a catalogue path for removal/writes."""
        item_id = record["id"]
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", item_id):
            raise UserError("Invalid extension identity.")
        root = self.root.absolute()
        parent = root / "skills" / item_id if kind == "skills" else root
        files = (
            [parent / "SKILL.md", parent / "binding.json"]
            if kind == "skills"
            else [root / f"mcp-{item_id}.json"]
        )
        expected = files[0]
        if Path(record["path"]).absolute() != expected:
            raise UserError("The saved extension path does not match its owned files.")
        candidates = [root, parent, *files]
        if kind == "skills":
            candidates.append(root / "skills")
        for path in candidates:
            if path.exists() or path.is_symlink():
                if linked(path):
                    raise UserError("This extension contains a linked path. Its target will be kept.")
                if path.resolve() != path.absolute():
                    raise UserError("This extension path is redirected. Nothing was deleted.")
        if any(not p.resolve().is_relative_to(root.resolve()) for p in files):
            raise UserError("The extension files are outside the managed folder.")
        for path in files:
            if path.exists() and not path.is_file():
                raise UserError("An extension file was replaced with a folder. Nothing was deleted.")
        return files

    @locked
    def deletion_preview(self, kind, item_id):
        record = self.store.get(self.record_kind(kind), item_id)
        files = self.owned_files(kind, record)
        if kind == "connections" and self.active.get(item_id):
            raise UserError(
                "Wait for this server's current discovery or tool call to finish before deleting it. You can switch it off now."
            )
        for model_kind in ("model", "text_model"):
            for model in self.store.list(model_kind):
                for field in ("path", "config_path"):
                    if model.get(field) and Path(model[field]).absolute() in files:
                        raise UserError("A registered model uses one of these files. Nothing was deleted.")
        return {
            "id": item_id,
            "kind": kind,
            "name": record["name"],
            "paths": [str(p) for p in files],
            "model_count": len(record["model_ids"]),
            "description": "Permanently removes this extension from Servus and deletes only the listed managed files.",
            "preserved": "Original imports, models, chats, action history and independently installed server software stay in place.",
        }

    @locked
    def delete(self, kind, item_id, confirmation):
        self.store.flush_files()
        preview = self.deletion_preview(kind, item_id)
        if confirmation != preview["name"]:
            raise UserError("Type the exact extension name to confirm permanent deletion.")
        record_kind = self.record_kind(kind)
        record = self.store.get(record_kind, item_id)
        files = self.owned_files(kind, record)
        # Non-recursive removal: extra user files inside a skill folder are not ours to erase.
        try:
            for path in files:
                path.unlink(missing_ok=True)
            if kind == "skills":
                try:
                    files[0].parent.rmdir()
                except OSError:
                    pass  # Preserve any additional files.
        except OSError as exc:
            raise UserError(
                "Could not remove the managed files. Close editors using them and retry deletion."
            ) from exc
        if kind == "connections":
            self.revoke_approvals(item_id)
        if item_id == "servus-guide" and kind == "skills":
            self.store.put("settings", {"id": "extension_preferences", "guide_removed": True})
        self.store.remove_records([(record_kind, item_id)])
        return {"message": preview["name"] + " deleted.", "deleted_paths": preview["paths"]}

    @locked
    def document(self, kind, item_id):
        record = self.store.get(self.record_kind(kind), item_id)
        if kind == "skills":
            return {"filename": "SKILL.md", "content": self.skill_document(record)}
        fields = {k: v for k, v in record.items() if k in Connection.model_fields}
        fields.update(enabled=False, model_ids=[], allowed_tools=[], confirmation_tools=[])
        return {"filename": "mcp.json", "content": json.dumps(fields, indent=2, ensure_ascii=False)}
