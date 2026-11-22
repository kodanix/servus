import hashlib
import os
from pathlib import Path

from servus.core.config import UserError


def regular(path):
    return not path.is_symlink() and not (getattr(path.lstat(), "st_file_attributes", 0) & 0x400)


def files_under(root):
    if not root.exists():
        return []
    if not regular(root):
        raise UserError(f"Linked folders/files cannot be included: {root}")
    if root.is_file():
        return [root]
    result = []
    for directory, dirs, files in os.walk(root, followlinks=False):
        for name in [*dirs, *files]:
            path = Path(directory) / name
            if not regular(path):
                raise UserError(f"Linked folders/files cannot be included: {path}")
        result.extend(Path(directory) / name for name in files)
    return result


def digest(path, context=None):
    checksum = hashlib.sha256()
    with path.open("rb") as handle:
        while chunk := handle.read(4 * 1024 * 1024):
            if context:
                context.check()
            checksum.update(chunk)
    return checksum.hexdigest()


def rebase(value, mappings):
    if isinstance(value, dict):
        paths = {
            "path",
            "folder",
            "config_path",
            "extracted_path",
            "model_path",
            "image_root",
            "text_root",
            "data_dir",
            "projects_dir",
            "source",
            "destination",
            "cwd",
        }
        return {
            key: rebase(item, mappings) if isinstance(item, (dict, list)) or key in paths else item
            for key, item in value.items()
        }
    if isinstance(value, list):
        return [rebase(item, mappings) for item in value]
    if isinstance(value, str):
        for source, target in sorted(mappings, key=lambda pair: len(str(pair[0])), reverse=True):
            old = str(source).replace("\\", "/").rstrip("/")
            text = value.replace("\\", "/")
            if text.casefold() == old.casefold():
                return str(target)
            if text.casefold().startswith(old.casefold() + "/"):
                return str(Path(target) / text[len(old) + 1 :])
    return value


def new_destination(value, protected):
    path = Path(value).expanduser().resolve()
    if path.exists():
        raise UserError("Choose a new folder that does not already exist.")
    if any(path == root or path.is_relative_to(root) or root.is_relative_to(path) for root in protected):
        raise UserError("Choose a destination outside the current workspace and model folders.")
    parent = path.parent
    if not parent.is_dir() or not regular(parent):
        raise UserError("The destination's parent must be an existing regular folder.")
    return path
