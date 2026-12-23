"""Collect stable application error/status text; never translates external or user content."""

import ast
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1]
messages = set()
for path in (root / "src/servus").rglob("*.py"):
    if "web" in path.parts:
        continue
    tree = ast.parse(path.read_text(encoding="utf-8-sig"))
    if path.name == "templates.py" and "tasks" in path.parts:
        for node in ast.walk(tree):
            if isinstance(node, ast.Dict):
                for key, value in zip(node.keys, node.values, strict=True):
                    if (
                        isinstance(key, ast.Constant)
                        and key.value in {"name", "description", "input_label"}
                        and isinstance(value, ast.Constant)
                        and isinstance(value.value, str)
                    ):
                        messages.add(value.value)
    if path.name == "templates.py" and "projects" in path.parts:
        for node in ast.walk(tree):
            if (
                isinstance(node, ast.Constant)
                and isinstance(node.value, str)
                and (" " in node.value or node.value == "Custom")
                and "\n" not in node.value
                and not node.value.startswith("Built-in project layouts")
            ):
                messages.add(node.value)
    for node in ast.walk(tree):
        if not isinstance(node, ast.Call):
            continue
        name = (
            node.func.id
            if isinstance(node.func, ast.Name)
            else node.func.attr
            if isinstance(node.func, ast.Attribute)
            else ""
        )
        candidates = (
            node.args[:1]
            if name in {"UserError", "ValueError"}
            else node.args[1:2]
            # The words of a running job and its title.
            if name in {"update", "submit"}
            else []
        )
        candidates += [item.value for item in node.keywords if item.arg in {"detail", "message"}]
        for candidate in candidates:
            if (
                isinstance(candidate, ast.Constant)
                and isinstance(candidate.value, str)
                and len(candidate.value) > 4
            ):
                messages.add(candidate.value)
(root / "frontend/src/shared/i18n/server-messages.json").write_text(
    json.dumps(sorted(messages), ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
)
print(f"{len(messages)} stable server messages extracted.")
