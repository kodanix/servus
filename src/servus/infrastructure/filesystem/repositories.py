"""Explicit repository reads. Imported code is data and is never run on the host."""

import os
import re
import shutil
from pathlib import Path

from servus.core.config import UserError
from servus.infrastructure.filesystem.workspace_files import MAX_FILES, MAX_TOTAL, checked_root, clean_path
from servus.infrastructure.processes import bounded_output

EXCLUDED = {
    ".git",
    ".hg",
    ".svn",
    "node_modules",
    ".venv",
    "venv",
    "__pycache__",
    "dist",
    "build",
    ".next",
    ".idea",
    ".vscode",
}
SENSITIVE = {".env", ".npmrc", ".pypirc", "credentials", "id_rsa", "id_ed25519"}
SECRET_NAME = re.compile(
    r"credential|secret|password|private.?key|api.?key|access.?key|service.?account|(^|[._-])(?:token|keys?)([._-]|$)",
    re.I,
)
SUFFIXES = {
    ".py",
    ".js",
    ".ts",
    ".tsx",
    ".jsx",
    ".json",
    ".md",
    ".txt",
    ".yaml",
    ".yml",
    ".toml",
    ".ini",
    ".cfg",
    ".css",
    ".html",
    ".sql",
    ".sh",
    ".ps1",
    ".cs",
    ".go",
    ".rs",
    ".c",
    ".h",
    ".cpp",
    ".java",
    ".kt",
    ".xml",
    ".svelte",
    ".vue",
}


def source_name(value):
    path = Path(value)
    name = path.name
    if any(part.casefold() in EXCLUDED or part.startswith(".") for part in path.parts[:-1]):
        return False
    if name.casefold() in SENSITIVE or name.casefold().startswith(".env") or SECRET_NAME.search(name):
        return False
    return path.suffix.lower() in SUFFIXES or name in {"Dockerfile", "Makefile", "LICENSE", ".gitignore"}


def repository_files(path):
    root = checked_root(Path(path).absolute())
    if not root.is_dir() or root == root.parent:
        raise UserError("Choose a repository folder, not a drive or a file.")
    files, skipped, total, visited = {}, 0, 0, 0
    seen = set()
    for base, dirs, names in os.walk(root, followlinks=False):
        visited += 1 + len(dirs) + len(names)
        if visited > 10000:
            raise UserError("This folder is too large to inspect. Choose a smaller source folder.")
        safe_dirs = []
        for name in sorted(dirs):
            if name.casefold() in EXCLUDED or name.startswith("."):
                continue
            try:
                checked_root(Path(base) / name)
            except (UserError, OSError):
                skipped += 1
                continue
            safe_dirs.append(name)
        dirs[:] = safe_dirs
        for name in sorted(names):
            file = Path(base) / name
            if not source_name(file.relative_to(root)):
                skipped += 1
                continue
            try:
                checked_root(file)
                if not file.is_file() or file.stat().st_size > 512 * 1024:
                    skipped += 1
                    continue
                before = file.stat()
                with file.open("rb") as reader:
                    body = reader.read(512 * 1024 + 1)
                checked_root(file)
                after = file.stat()
                if len(body) > 512 * 1024 or (before.st_mtime_ns, before.st_size) != (
                    after.st_mtime_ns,
                    after.st_size,
                ):
                    raise UserError("A source file changed during import.")
                body.decode("utf-8")
                if b"\x00" in body:
                    raise ValueError()
            except (OSError, UnicodeError, ValueError, UserError):
                skipped += 1
                continue
            total += len(body)
            if len(files) >= MAX_FILES or total > MAX_TOTAL:
                raise UserError("Choose a smaller source folder: imports support 500 text files and 32 MiB.")
            name = clean_path(file.relative_to(root).as_posix())
            if name.casefold() in seen:
                raise UserError("Source filenames must be unique including letter case.")
            seen.add(name.casefold())
            files[name] = body
    if not files:
        raise UserError("No supported source files were found in this folder.")
    return root, files, skipped


def git_view(path, mode):
    if mode not in {"status", "diff"}:
        raise UserError("Choose a Git status or diff view.")
    root = checked_root(Path(path))
    executable = shutil.which("git")
    if not executable:
        return {"available": False, "text": "Git is optional. Install Git to view source status and diffs."}
    if not (root / ".git").exists():
        return {"available": False, "text": "This source folder has no Git repository metadata."}
    metadata = checked_root(root / ".git")
    if not metadata.is_dir():
        raise UserError(
            "Linked Git worktrees are not supported by this source viewer. Import a regular checkout."
        )
    env = {
        key: value
        for key, value in os.environ.items()
        if key.upper()
        in {"SYSTEMROOT", "WINDIR", "PATH", "TEMP", "TMP", "HOME", "USERPROFILE", "LOCALAPPDATA"}
    }
    env.update(GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull, GIT_TERMINAL_PROMPT="0")
    args = [
        executable,
        "--no-optional-locks",
        "--no-pager",
        "-c",
        "core.fsmonitor=false",
        "-c",
        "core.hooksPath=" + os.devnull,
        "-c",
        "core.untrackedCache=false",
        "-c",
        "diff.external=",
        "-c",
        "core.worktree=" + str(root),
        "--git-dir=" + str(metadata),
        "--work-tree=" + str(root),
        "-C",
        str(root),
    ]
    try:
        config_code, filters, filters_truncated = bounded_output(
            [
                *args,
                "config",
                "--null",
                "--name-only",
                "--get-regexp",
                r"^filter\..*\.(clean|smudge|process)$",
            ],
            env=env,
        )
        if filters or filters_truncated or config_code not in {0, 1}:
            raise UserError(
                "This checkout has custom Git filters. View its Git changes outside Servus; imported code is still available here."
            )
        code, inventory, truncated = bounded_output([*args, "ls-files", "-z"], env=env)
        if code or truncated:
            raise UserError("The Git file inventory is too large or unavailable.")
        paths = [
            clean_path(name)
            for name in inventory.decode("utf-8", errors="strict").split("\0")
            if name and source_name(name)
        ]
        if len(paths) > 500 or sum(len(name) for name in paths) > 20000:
            raise UserError("The Git view supports at most 500 source paths. Choose a smaller checkout.")
        for name in paths:
            checked_root(root / name)
        if not paths:
            return {
                "available": True,
                "text": "No supported non-sensitive tracked files.",
                "truncated": False,
            }
        command = (
            ["status", "--short", "--untracked-files=no", "--ignore-submodules=all", "--", *paths]
            if mode == "status"
            else [
                "diff",
                "--no-ext-diff",
                "--no-textconv",
                "--no-renames",
                "--ignore-submodules=all",
                "--",
                *paths,
            ]
        )
        code, output, truncated = bounded_output([*args, *command], env=env)
    except (OSError, UnicodeError):
        raise UserError("Git could not read this folder within 15 seconds.") from None
    if code and not truncated:
        raise UserError(
            "Git could not read this source folder. Check its ownership and repository status outside Servus."
        )
    return {"available": True, "text": output.decode("utf-8", errors="replace"), "truncated": truncated}
