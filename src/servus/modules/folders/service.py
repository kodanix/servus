"""Folders on this computer that the person has allowed the in-app assistant to use.

Nothing here is reachable until a person shares a folder in Servus. The assistant may ask for a
folder, but only a person can allow it. Inside a shared folder the assistant can look, read text,
create, copy, move and zip. It can never delete or overwrite, and never leave the folder.
"""

import os
import shutil
import zipfile
from pathlib import Path

from servus.core.config import UserError
from servus.core.identity import now, uid

MAX_LIST = 500
MAX_TEXT = 200 * 1024
MAX_ITEMS = 20_000
MAX_BYTES = 20 * 1024**3


class SharedFolders:
    def __init__(self, store, protected=()):
        self.store = store
        # Servus's own data must never be shared: it holds chats, keys' metadata and models.
        self.protected = [Path(path).resolve() for path in protected]

    # People: share, stop sharing, answer a request.

    def list(self):
        return [{**row, "available": Path(row["path"]).is_dir()} for row in self.store.list("shared_folder")]

    def checked_folder(self, value):
        path = Path(str(value).strip()).expanduser()
        if not path.is_absolute():
            raise UserError("Give the full path of the folder, for example C:\\Users\\You\\Documents\\Work.")
        try:
            path = path.resolve(strict=True)
        except OSError:
            raise UserError("This folder could not be found.") from None
        if not path.is_dir():
            raise UserError("This is a file. Choose a folder.")
        if path.parent == path:
            raise UserError("A whole drive cannot be shared. Choose a folder inside it.")
        if path == Path.home().resolve():
            raise UserError("Your whole home folder cannot be shared. Choose a folder inside it.")
        for own in self.protected:
            if path == own or own in path.parents or path in own.parents:
                raise UserError("This folder contains Servus's own data and cannot be shared.")
        return path

    def share(self, value):
        path = self.checked_folder(value)
        with self.store.lock:
            existing = next(
                (row for row in self.store.list("shared_folder") if row["path"] == str(path)), None
            )
            if existing:
                return existing
            record = {"id": uid(), "name": path.name, "path": str(path), "created_at": now()}
            return self.store.put("shared_folder", record)

    def unshare(self, identity):
        record = self.store.get("shared_folder", identity)
        self.store.remove_records([("shared_folder", record["id"])])
        return {"removed": True}

    def requests(self, chat_id=None):
        return [
            row
            for row in self.store.list("folder_request")
            if row["status"] == "pending" and chat_id in (None, row["chat_id"])
        ]

    def ask(self, chat_id, value, reason):
        """Called for the assistant. Records the wish; changes no permission."""
        path = self.checked_folder(value)
        shared = next((row for row in self.store.list("shared_folder") if row["path"] == str(path)), None)
        if shared:
            return {"status": "already_shared", "folder_id": shared["id"], "name": shared["name"]}
        with self.store.lock:
            pending = next((row for row in self.requests(chat_id) if row["path"] == str(path)), None)
            if not pending:
                pending = self.store.put(
                    "folder_request",
                    {
                        "id": uid(),
                        "chat_id": chat_id,
                        "path": str(path),
                        "reason": reason,
                        "status": "pending",
                        "created_at": now(),
                    },
                )
        return {
            "status": "waiting_for_permission",
            "request_id": pending["id"],
            "folder": str(path),
            "message": "Nothing was done yet. The person must allow this folder first. Stop now and tell "
            "them: Servus is asking for permission in this chat; press Allow, then ask again.",
        }

    def decide(self, identity, allow):
        with self.store.lock:
            request = self.store.get("folder_request", identity)
            if request["status"] != "pending":
                raise UserError("This request was already answered.")
            folder = self.share(request["path"]) if allow else None
            request.update(status="allowed" if allow else "denied", answered_at=now())
            self.store.put("folder_request", request)
        return {"status": request["status"], "folder": folder}

    # Assistant: everything below stays inside one shared folder.

    def root(self, identity):
        record = self.store.get("shared_folder", identity)
        root = Path(record["path"])
        if not root.is_dir():
            raise UserError("This shared folder is not available right now.")
        return root.resolve()

    def inside(self, identity, relative, *, exists=None):
        root = self.root(identity)
        text = str(relative or "").replace("\\", "/").strip()
        parts = [part for part in text.split("/") if part not in ("", ".")]
        if text.startswith("/") or ".." in parts or any(":" in part for part in parts):
            raise UserError("Use a path inside the shared folder, for example reports/2026.")
        target = root.joinpath(*parts)
        # A link inside the folder must not lead out of it.
        real = target.resolve()
        if real != root and root not in real.parents:
            raise UserError("This path leads outside the shared folder.")
        if exists is True and not target.exists():
            raise UserError("This file or folder does not exist in the shared folder.")
        if exists is False and (target.exists() or target.is_symlink()):
            raise UserError(
                "Something with this name already exists. Nothing is overwritten; choose a new name."
            )
        return root, target

    def entries(self, identity, relative=""):
        root, folder = self.inside(identity, relative, exists=True)
        if not folder.is_dir():
            raise UserError("This is a file. List its folder instead.")
        rows = []
        for item in sorted(folder.iterdir(), key=lambda entry: (not entry.is_dir(), entry.name.lower())):
            if item.is_symlink():
                continue
            is_dir = item.is_dir()
            rows.append(
                {
                    "name": item.name,
                    "path": item.relative_to(root).as_posix(),
                    "type": "folder" if is_dir else "file",
                    "size_bytes": None if is_dir else item.stat().st_size,
                }
            )
        return {
            "folder_id": identity,
            "path": folder.relative_to(root).as_posix(),
            "items": rows[:MAX_LIST],
            "more": max(0, len(rows) - MAX_LIST),
        }

    def read_text(self, identity, relative):
        _, target = self.inside(identity, relative, exists=True)
        if not target.is_file():
            raise UserError("Only files can be read.")
        if target.stat().st_size > MAX_TEXT:
            raise UserError("This file is larger than 200 KB and cannot be read here.")
        try:
            return {"path": relative, "text": target.read_bytes().decode("utf-8")}
        except UnicodeDecodeError:
            raise UserError("This is not a plain text file.") from None

    def write_text(self, identity, relative, text):
        _, target = self.inside(identity, relative, exists=False)
        if not target.parent.is_dir():
            raise UserError("Create the folder first.")
        with open(target, "x", encoding="utf-8", newline="") as handle:
            handle.write(text)
        return {"created": relative, "size_bytes": target.stat().st_size}

    def make_folder(self, identity, relative):
        _, target = self.inside(identity, relative, exists=False)
        target.mkdir(parents=True)
        return {"created": relative}

    def measured(self, source):
        """Plain files below `source` (links skipped), refused when too many or too large."""
        if source.is_symlink():
            raise UserError("Links cannot be copied, moved or zipped.")
        if source.is_file():
            files = [source]
        else:
            files = []
            for folder, names, filenames in os.walk(source, followlinks=False):
                names[:] = [name for name in names if not (Path(folder) / name).is_symlink()]
                files += [Path(folder) / name for name in filenames if not (Path(folder) / name).is_symlink()]
                if len(files) > MAX_ITEMS:
                    raise UserError("This folder has more than 20,000 files. Choose a smaller part of it.")
        total = sum(item.stat().st_size for item in files)
        if total > MAX_BYTES:
            raise UserError("This is larger than 20 GB. Choose a smaller part of it.")
        return files, total

    def room(self, target, total):
        if shutil.disk_usage(target.parent).free < total + 256 * 1024**2:
            raise UserError("There is not enough free disk space for this.")

    def pair(self, from_folder, source, to_folder, destination):
        _, origin = self.inside(from_folder, source, exists=True)
        root, target = self.inside(to_folder, destination, exists=False)
        if origin == self.root(from_folder):
            raise UserError("Choose something inside the shared folder, not the whole folder.")
        if not target.parent.is_dir():
            raise UserError("The destination folder does not exist. Create it first.")
        if origin.is_dir() and (target == origin or origin in target.resolve().parents):
            raise UserError("A folder cannot be placed inside itself.")
        return origin, target

    def copy(self, from_folder, source, to_folder, destination):
        origin, target = self.pair(from_folder, source, to_folder, destination)
        files, total = self.measured(origin)
        self.room(target, total)
        if origin.is_file():
            shutil.copy2(origin, target)
        else:
            shutil.copytree(
                origin,
                target,
                symlinks=True,
                ignore=lambda folder, names: [n for n in names if (Path(folder) / n).is_symlink()],
            )
        return {"copied_to": destination, "files": len(files), "size_bytes": total}

    def move(self, from_folder, source, to_folder, destination):
        origin, target = self.pair(from_folder, source, to_folder, destination)
        files, total = self.measured(origin)
        if origin.stat().st_dev != target.parent.stat().st_dev:
            self.room(target, total)
        shutil.move(str(origin), str(target))
        return {"moved_to": destination, "files": len(files), "size_bytes": total}

    def zip(self, identity, relative, destination):
        root, origin = self.inside(identity, relative, exists=True)
        if not str(destination).lower().endswith(".zip"):
            destination = f"{destination}.zip"
        _, target = self.inside(identity, destination, exists=False)
        if not target.parent.is_dir():
            raise UserError("The destination folder does not exist. Create it first.")
        files, total = self.measured(origin)
        self.room(target, total)
        base = origin.parent if origin != root else root
        try:
            with zipfile.ZipFile(target, "x", zipfile.ZIP_DEFLATED) as archive:
                for item in files:
                    if item != target:
                        archive.write(item, item.relative_to(base).as_posix())
        except BaseException:
            target.unlink(missing_ok=True)
            raise
        return {"created": destination, "files": len(files), "size_bytes": target.stat().st_size}
