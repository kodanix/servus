"""Validate the public source boundary and optionally create a clean source ZIP."""

import argparse
import os
import re
import stat
import subprocess
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PRIVATE_PARTS = {
    ".git", ".venv", "node_modules", "__pycache__", ".pytest_cache", ".ruff_cache",
    ".release-keys", ".playwright-mcp", "test-results", "playwright-report",
}
PRIVATE_ROOTS = {"data", "projects", "artifacts", "dist", "build", "plans"}
GENERATED = ("desktop/out/", "desktop/runtime/", "desktop/resources/", "src/servus/web/", "frontend/dist/")
PRIVATE_SUFFIXES = {
    ".log", ".sqlite", ".sqlite3", ".db", ".pyc", ".pyo", ".gguf", ".safetensors",
    ".bin", ".pt", ".pth", ".pkl", ".ckpt", ".onnx", ".h5", ".npz",
}
SECRETS = (
    re.compile(rb"-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----"),
    re.compile(rb"\b(?:hf_|ghp_|github_pat_)[A-Za-z0-9_]{24,}\b"),
    re.compile(rb"\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}\b"),
)


def candidate_paths(root):
    result = subprocess.run(
        ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
        cwd=root, check=True, capture_output=True,
    )
    return sorted({Path(os.fsdecode(name)) for name in result.stdout.split(b"\0") if name})


def inspect_sources(root, paths):
    errors, accepted = [], []
    home = str(Path.home()).encode()
    for relative in paths:
        label = relative.as_posix()
        parts = {part.lower() for part in relative.parts}
        if (
            relative.is_absolute() or ".." in relative.parts
            or not relative.parts or relative.parts[0].lower() in PRIVATE_ROOTS
            or parts & PRIVATE_PARTS or label.startswith(GENERATED)
            or relative.suffix.lower() in PRIVATE_SUFFIXES
            or relative.name.startswith(".env") and relative.name != ".env.example"
            or relative.name.endswith((".pem.private", ".tsbuildinfo"))
        ):
            errors.append(f"{label}: private or generated content is not release source")
            continue
        path = root / relative
        if not path.exists():
            continue
        if not path.is_file():
            errors.append(f"{label}: expected a regular source file")
            continue
        if any(
            item.is_symlink() or getattr(item.lstat(), "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
            for item in (path, *path.parents) if item != root and root in item.parents
        ):
            errors.append(f"{label}: linked files or directories cannot be released")
            continue
        if path.stat().st_size > 16 * 1024 * 1024:
            errors.append(f"{label}: unexpected large source file; review before releasing")
            continue
        content = path.read_bytes()
        if any(pattern.search(content) for pattern in SECRETS):
            errors.append(f"{label}: possible credential or private key; review without publishing it")
        elif home.lower() in content.lower() or home.replace(b"\\", b"/").lower() in content.lower():
            errors.append(f"{label}: contains the build user's home path")
        else:
            accepted.append(relative)
    return accepted, errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, help="Write a source ZIP after all checks pass")
    args = parser.parse_args()
    paths, errors = inspect_sources(ROOT, candidate_paths(ROOT))
    if errors:
        raise SystemExit("Release source check failed:\n" + "\n".join(errors))
    print(f"Release source check passed: {len(paths)} files; no local data, caches, weights or detected credentials.")
    if args.output:
        destination = args.output.resolve()
        if destination.exists():
            raise SystemExit("Output already exists. Choose a new filename; releases are not overwritten.")
        if not destination.is_relative_to(ROOT / "dist"):
            raise SystemExit("Write source releases under dist/ so they cannot enter the source archive.")
        destination.parent.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(destination, "x", compression=zipfile.ZIP_DEFLATED) as archive:
            for relative in paths:
                info = zipfile.ZipInfo("Servus/" + relative.as_posix())
                info.external_attr = (stat.S_IFREG | 0o644) << 16
                info.compress_type = zipfile.ZIP_DEFLATED
                archive.writestr(info, (ROOT / relative).read_bytes())
        print(f"Created {destination.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
