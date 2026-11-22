"""Enforce Servus module boundaries without importing the application."""

from __future__ import annotations

import ast
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "src/servus"
FRONTEND = ROOT / "frontend/src"


def backend_imports(path: Path, tree: ast.AST):
    module = "servus." + ".".join(path.relative_to(BACKEND).with_suffix("").parts)
    package = module.split(".")[:-1]
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                yield node.lineno, alias.name
        elif isinstance(node, ast.ImportFrom):
            if node.level:
                prefix = package[: len(package) - node.level + 1]
                target = ".".join(prefix + ([node.module] if node.module else []))
            else:
                target = node.module or ""
            yield node.lineno, target


def backend_errors():
    service_names = {"service.py", "policies.py", "repository.py", "actions.py", "context.py", "graph.py"}
    for path in BACKEND.rglob("*.py"):
        relative = path.relative_to(BACKEND)
        if relative.parts[0] == "web":
            continue
        tree = ast.parse(path.read_text(encoding="utf-8-sig"), filename=str(relative))
        label = str(path.relative_to(ROOT))
        for line, target in backend_imports(path, tree):
            if relative.parts[0] == "modules" and target.split(".")[0] in {
                "subprocess",
                "keyring",
                "docker",
                "podman",
                "openai",
            }:
                yield f"{label}:{line}: external runtime and credential clients belong in infrastructure"
            if relative.parts[0] == "core" and target.startswith(
                ("servus.app", "servus.modules", "servus.runtime", "servus.infrastructure")
            ):
                yield f"{label}:{line}: core cannot depend on {target}"
            if relative.parts[0] == "modules" and target.startswith("servus.app"):
                yield f"{label}:{line}: features must not import application wiring or HTTP helpers"
            if (
                relative.parts[0] == "modules"
                and path.name in service_names
                and target.startswith(("fastapi", "starlette"))
            ):
                yield f"{label}:{line}: feature behavior must not depend on HTTP transport"
        if relative.parts[:2] != ("infrastructure", "persistence"):
            for node in ast.walk(tree):
                if (
                    isinstance(node, ast.Call)
                    and isinstance(node.func, ast.Attribute)
                    and node.func.attr in {"execute", "executemany", "executescript"}
                    and isinstance(node.func.value, ast.Attribute)
                    and node.func.value.attr == "db"
                ):
                    yield f"{label}:{node.lineno}: SQL belongs in persistence infrastructure"


IMPORT = re.compile(r"(?:\bfrom\s*|\bimport\s*\(?\s*)[\"']([^\"']+)[\"']")


def frontend_errors():
    for path in FRONTEND.rglob("*"):
        if path.suffix not in {".ts", ".tsx"}:
            continue
        relative = path.relative_to(FRONTEND)
        source = path.read_text(encoding="utf-8-sig")
        for match in IMPORT.finditer(source):
            specifier = match[1]
            if not specifier.startswith("."):
                continue
            target = (path.parent / specifier).resolve()
            candidates = [
                target,
                *(Path(str(target) + ext) for ext in (".ts", ".tsx", ".css")),
                target / "index.ts",
                target / "index.tsx",
            ]
            line = source[: match.start()].count("\n") + 1
            label = f"{path.relative_to(ROOT)}:{line}"
            if not any(candidate.is_file() for candidate in candidates):
                yield f"{label}: unresolved relative import {specifier}"
            if target.is_relative_to(FRONTEND):
                target_parts = target.relative_to(FRONTEND).parts
                if relative.parts[0] == "shared" and target_parts[0] in {"app", "features"}:
                    yield f"{label}: shared code cannot import {target_parts[0]}"
                if relative.parts[0] == "features" and target_parts[0] == "app":
                    yield f"{label}: features cannot import application composition"


def main() -> None:
    errors = [*backend_errors(), *frontend_errors()]
    if errors:
        raise SystemExit("Architecture boundary violations:\n" + "\n".join(errors))
    print("Architecture boundaries and frontend relative imports passed.")


if __name__ == "__main__":
    main()
