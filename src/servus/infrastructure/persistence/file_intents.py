"""Replay exact-file operations after their catalogue transaction commits."""

import json
import os
import re
import shutil
from pathlib import Path

from servus.core.config import UserError
from servus.infrastructure.filesystem import atomic


def replay(db, data_dir):
    for path, source in db.execute("SELECT path, source FROM file_moves").fetchall():
        if Path(source).exists():
            Path(source).replace(path)
        elif not Path(path).exists():
            raise UserError("A saved file is missing. Restore its project from backup before continuing.")
        db.execute("DELETE FROM file_moves WHERE path=?", (path,))
    for path, content in db.execute("SELECT path, content FROM file_writes").fetchall():
        value = json.loads(content)
        (atomic.write_text if isinstance(value, str) else atomic.write_json)(Path(path), value)
        db.execute("DELETE FROM file_writes WHERE path=? AND content=?", (path, content))
    for name, scope in db.execute("SELECT path, scope FROM file_deletes").fetchall():
        path = Path(name)
        validate_delete(path, scope, data_dir)
        if scope == "chat-folder":
            protect_models(db, path)
            if path.exists():
                shutil.rmtree(path)
        else:
            path.unlink(missing_ok=True)
        db.execute("DELETE FROM file_deletes WHERE path=?", (name,))


def validate_delete(path, scope, data_dir):
    """Recheck persisted scope at replay, including moved or linked parents."""
    path = Path(path)
    canonical = path.is_absolute() and path.resolve() == path
    if scope == "image-output":
        permitted = path.parent.name == "outputs" and path.suffix in {".png", ".json"}
        message = "An image cleanup path changed. Restore its original project folder before continuing."
    elif scope == "profile":
        permitted = path.parent == (data_dir / "profiles").resolve() and path.suffix == ".json"
        message = "A profile cleanup path changed. Restore the original profiles folder before continuing."
    elif scope == "agent":
        permitted = (
            path.parent == (data_dir / "agents").resolve() and path.suffix == ".json" and path.stem.isalnum()
        )
        message = "An agent cleanup path changed. Restore the original agents folder before continuing."
    elif scope == "chat-folder":
        permitted = path.parent == data_dir / "chats" and re.fullmatch(r"[0-9a-f]{32}", path.name)
        message = "The chat cleanup folder changed. Restore its original location before continuing."
        if canonical and permitted:
            validate_chat_tree(path)
    else:
        permitted = False
        message = "Unknown file cleanup scope. Upgrade Servus before continuing."
    if not canonical or not permitted:
        raise UserError(message)


def validate_chat_tree(path):
    """Never follow a junction, symlink or other reparse point during cleanup."""

    def regular(item):
        return not item.is_symlink() and not (getattr(item.lstat(), "st_file_attributes", 0) & 0x400)

    if path.exists() and (not path.is_dir() or not regular(path)):
        raise UserError("The chat folder is linked or is not a directory. Nothing was deleted.")
    for directory, folders, files in os.walk(path, followlinks=False):
        for name in [*folders, *files]:
            child = Path(directory) / name
            if not regular(child):
                raise UserError(
                    "The chat contains a linked file or folder. Remove the link before deleting the chat."
                )


def protect_models(db, folder):
    for (body,) in db.execute("SELECT body FROM records WHERE kind IN ('model', 'text_model')").fetchall():
        model = json.loads(body)
        if model.get("path"):
            path = Path(model["path"]).resolve()
            if path.is_relative_to(folder) or folder.is_relative_to(path):
                raise UserError(
                    "A registered model overlaps this chat folder. Move the model to the shared library first."
                )
