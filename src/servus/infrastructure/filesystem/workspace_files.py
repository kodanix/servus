"""Bounded portable file snapshots shared by project code and container workspaces."""

import base64
import binascii
import hashlib
import re
import stat
from pathlib import Path, PurePosixPath

from servus.core.config import UserError

MAX_FILES = 500
MAX_FILE = 8 * 1024**2
MAX_TOTAL = 32 * 1024**2
RESERVED = {
    "CON",
    "PRN",
    "AUX",
    "NUL",
    *(f"COM{i}" for i in range(1, 10)),
    *(f"LPT{i}" for i in range(1, 10)),
}


def clean_path(value):
    path = PurePosixPath(value)
    parts = value.split("/")
    if (
        not value
        or len(value) > 240
        or path.is_absolute()
        or "\\" in value
        or ":" in value
        or any(
            not p
            or p in {".", ".."}
            or p.endswith((".", " "))
            or p.split(".")[0].upper() in RESERVED
            or any(ord(c) < 32 for c in p)
            for p in parts
        )
        or parts[0] in {".servus", ".packages", "node_modules"}
    ):
        raise UserError("Use a relative workspace filename without links, reserved names or parent paths.")
    return path.as_posix()


def digest(content):
    return hashlib.sha256(content).hexdigest()


def encode_files(files):
    return [
        {"path": p, "content": base64.b64encode(body).decode("ascii")} for p, body in sorted(files.items())
    ]


def decode_files(rows):
    if not isinstance(rows, list) or len(rows) > MAX_FILES:
        raise UserError("A workspace snapshot can contain at most 500 files.")
    result, seen, total = {}, set(), 0
    for row in rows:
        if not isinstance(row, dict) or set(row) != {"path", "content"} or not isinstance(row["path"], str):
            raise UserError("The workspace returned an invalid file inventory.")
        name = clean_path(row["path"])
        if name.casefold() in seen:
            raise UserError("Workspace files must have unique names, including letter case.")
        seen.add(name.casefold())
        try:
            if not isinstance(row["content"], str) or len(row["content"]) > MAX_FILE * 4 // 3 + 4:
                raise ValueError()
            body = base64.b64decode(row["content"], validate=True)
        except (ValueError, binascii.Error) as exc:
            raise UserError("The workspace returned invalid or oversized file content.") from exc
        total += len(body)
        if len(body) > MAX_FILE or total > MAX_TOTAL:
            raise UserError("Keep workspace files below 8 MiB each and 32 MiB in total.")
        result[name] = body
    # A file cannot also be another file's parent on a case-insensitive filesystem.
    for name in seen:
        if any(
            parent.as_posix().casefold() in seen
            for parent in PurePosixPath(name).parents
            if str(parent) != "."
        ):
            raise UserError("A workspace filename conflicts with another file's folder.")
    return result


def checked_root(path):
    path = Path(path)
    if not path.is_absolute() or path.resolve() != path:
        raise UserError("The workspace folder changed or contains a linked path.")
    for part in [path, *path.parents]:
        if part.exists():
            mode = part.lstat()
            if stat.S_ISLNK(mode.st_mode) or getattr(mode, "st_file_attributes", 0) & 0x400:
                raise UserError("Linked workspace folders are not supported.")
    return path


def load_snapshot(folder, inventory):
    root = checked_root(Path(folder))
    result = {}
    for item in inventory:
        name = clean_path(item["path"])
        file = root / name
        checked_root(file)
        if not file.is_file() or file.stat().st_size > MAX_FILE:
            raise UserError("A workspace file is missing or too large. Restore its saved snapshot.")
        body = file.read_bytes()
        if digest(body) != item["sha256"]:
            raise UserError("A workspace file changed outside Servus. Import it explicitly before running.")
        result[name] = body
    decode_files(encode_files(result))
    return result


def sanitized_log(text):
    text = re.sub(r"\x1b\][^\x07]*(?:\x07|\x1b\\)", "", str(text))
    text = re.sub(r"\x1b\[[0-?]*[ -/]*[@-~]", "", text)
    return "".join(c for c in text if c in "\n\r\t" or ord(c) >= 32)[: 128 * 1024]
