"""Explicit, bounded read-only folder grants. A grant never permits writes."""

import hashlib
import json
import os
import re
from pathlib import Path

from servus.core.config import UserError
from servus.core.identity import now, uid
from servus.modules.workspace.paths import regular

ALLOWED = {
    ".pdf",
    ".docx",
    ".xlsx",
    ".csv",
    ".tsv",
    ".txt",
    ".md",
    ".log",
    ".json",
    ".png",
    ".jpg",
    ".jpeg",
    ".webp",
}
SECRET = re.compile(
    r"(^\.|credential|secret|password|token|private.?key|api.?key|access.?key|service.?account|id_rsa|id_ed25519|^keys?[.])",
    re.I,
)
EXCLUDED = {"outputs", "tasks", "automations", "models", "node_modules", "venv", "data"}


def verified_project(store, project_id, writable=False):
    project = store.get("project", project_id)
    if writable and project.get("archived"):
        raise UserError("Restore this project before running or changing its tasks.")
    root = Path(project["folder"])
    marker = root / "project.json"
    if (
        not root.is_absolute()
        or root.resolve() != root.absolute()
        or not root.is_dir()
        or not regular(root)
        or not marker.is_file()
        or not regular(marker)
    ):
        raise UserError("The project folder could not be verified.")
    try:
        if json.loads(marker.read_text(encoding="utf-8")).get("id") != project_id:
            raise ValueError()
    except (ValueError, OSError):
        raise UserError("The project folder could not be verified.") from None
    return root


def verified_folder(value):
    path = Path(value).expanduser()
    if not path.is_absolute() or not path.is_dir() or path.parent == path:
        raise UserError("Choose an existing input folder, not an entire drive.")
    if path.resolve() != path.absolute() or any(not regular(parent) for parent in (path, *path.parents)):
        raise UserError("Choose a regular folder without symbolic links or junctions.")
    return path


class FolderSources:
    def __init__(self, store):
        self.store = store

    def authorize(self, request):
        verified_project(self.store, request.project_id, True)
        path = verified_folder(request.path)
        if path.name.casefold() in EXCLUDED:
            raise UserError(
                "Choose a separate input folder; generated outputs and application folders cannot be watched."
            )
        record = {
            "id": uid(),
            "kind": "folder",
            "project_id": request.project_id,
            "name": path.name,
            "path": str(path),
            "enabled": True,
            "read_only": True,
            "recursive": False,
            "created_at": now(),
            "updated_at": now(),
        }
        self.store.put("task_source", record)
        return record

    def revoke(self, identity):
        record = self.store.get("task_source", identity)
        record.update(enabled=False, updated_at=now())
        self.store.put("task_source", record)
        return record

    def snapshot(self, identity, project_id, max_items=25):
        record = self.store.get("task_source", identity)
        if (
            record.get("kind") != "folder"
            or record.get("project_id") != project_id
            or not record.get("enabled")
        ):
            raise UserError("Authorize an enabled folder for this project before reading it.")
        root = verified_folder(record["path"])
        candidates = []
        with os.scandir(root) as entries:
            for index, entry in enumerate(entries):
                if index >= 1000:
                    raise UserError("Choose a smaller input folder with fewer than 1,000 entries.")
                if (
                    entry.is_file(follow_symlinks=False)
                    and not SECRET.search(entry.name)
                    and Path(entry.name).suffix.lower() in ALLOWED
                ):
                    candidates.append(Path(entry.path))
        if len(candidates) > max_items:
            raise UserError(
                f"This folder has more than {max_items} supported files. Move the inputs into a smaller folder."
            )
        files, size = [], 0
        checksum = hashlib.sha256()
        for path in sorted(candidates, key=lambda item: item.name.casefold()):
            if not regular(path) or path.resolve().parent != root.resolve():
                raise UserError("Linked inputs are not supported. Use regular files.")
            before = path.stat()
            if before.st_size > 10 * 1024**2 or size + before.st_size > 40 * 1024**2:
                raise UserError("Folder inputs are limited to 10 MiB per file and 40 MiB per run.")
            with path.open("rb") as reader:
                content = reader.read(10 * 1024**2 + 1)
            after = path.stat()
            if (
                len(content) > 10 * 1024**2
                or (before.st_mtime_ns, before.st_size) != (after.st_mtime_ns, after.st_size)
                or not regular(path)
            ):
                raise UserError("An input changed while being read. Wait for the file to finish saving.")
            size += len(content)
            checksum.update(path.name.encode("utf-8"))
            checksum.update(b"\0" + hashlib.sha256(content).digest())
            files.append((path.name, content))
        return files, checksum.hexdigest()
