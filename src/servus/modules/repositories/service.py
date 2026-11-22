"""Project-owned code copies, reviewable edits and isolated test workspaces."""

import difflib
import json
from pathlib import Path
from urllib.parse import quote

from servus.core.config import UserError
from servus.core.identity import now, uid
from servus.infrastructure.filesystem.repositories import git_view, repository_files
from servus.infrastructure.filesystem.workspace_files import (
    MAX_FILE,
    checked_root,
    clean_path,
    decode_files,
    digest,
    encode_files,
)
from servus.modules.sandboxes.schemas import CreateWorkspace, Recipe


class Repositories:
    def __init__(self, store, sandboxes):
        self.store, self.sandboxes = store, sandboxes

    def get(self, identity, project_id=None):
        record = self.store.get("repository", identity)
        if project_id is not None and record["project_id"] != project_id:
            raise UserError("This code source belongs to another project.")
        if len(identity) != 32 or any(char not in "0123456789abcdef" for char in identity):
            raise UserError("This code source has an invalid identifier.")
        project = self.store.get("project", record["project_id"])
        root = checked_root(Path(project["folder"]))
        marker = checked_root(root / "project.json")
        try:
            if json.loads(marker.read_text(encoding="utf-8")).get("id") != record["project_id"]:
                raise ValueError()
        except (OSError, ValueError):
            raise UserError("The code project folder could not be verified.") from None
        expected = checked_root(root / "repositories" / identity)
        if Path(record["folder"]) != expected or not expected.is_dir():
            raise UserError("The code source folder no longer belongs to this project.")
        return record

    def workspace(self, identity):
        record = self.get(identity)
        workspace = self.sandboxes.get(record["workspace_id"])
        if workspace["project_id"] != record["project_id"]:
            raise UserError("The code workspace no longer belongs to this project.")
        return workspace

    def import_folder(self, request):
        project = self.sandboxes.project(request.project_id)
        root, files, skipped = repository_files(request.path)
        with self.sandboxes.lock, self.store.transaction(flush=True):
            workspace = self.sandboxes.create(
                CreateWorkspace(
                    project_id=project["id"], name=request.name, recipe=Recipe(template=request.template)
                )
            )
            self.sandboxes.save_snapshot(workspace, files)
            identity = uid()
            folder = checked_root(Path(project["folder"]) / "repositories" / identity)
            folder.mkdir(parents=True)
            record = {
                "id": identity,
                "name": request.name,
                "project_id": project["id"],
                "folder": str(folder),
                "source_path": str(root),
                "source_enabled": True,
                "workspace_id": workspace["id"],
                "created_at": now(),
                "file_count": len(files),
                "skipped_files": skipped,
            }
            self.store.persist("repository", record, folder / "repository.json")
        return record

    def read(self, identity):
        return {**self.get(identity), "workspace": self.workspace(identity)}

    def search(self, identity, query, limit=20):
        query = query.strip().casefold()
        if not query:
            return []
        files = self.sandboxes.files(self.workspace(identity))
        results = []
        for name, body in sorted(files.items()):
            for line_number, line in enumerate(body.decode("utf-8", errors="replace").splitlines(), 1):
                if query in line.casefold():
                    results.append({"path": name, "line": line_number, "text": line[:1000]})
                    if len(results) >= limit:
                        return results
        return results

    def git(self, identity, mode):
        record = self.get(identity)
        if not record.get("source_enabled") or not record.get("source_path"):
            raise UserError("Reconnect the original source folder before reading Git information.")
        return git_view(record["source_path"], mode)

    def configure_source(self, identity, request):
        record = self.get(identity)
        if request.enabled:
            self.sandboxes.project(record["project_id"])
            candidate = request.path or record.get("source_path")
            if not candidate:
                raise UserError("Choose the original source folder to reconnect Git reads.")
            root, _, _ = repository_files(candidate)
            record["source_path"] = str(root)
        record.update(source_enabled=request.enabled, updated_at=now())
        self.store.persist("repository", record, checked_root(Path(record["folder"]) / "repository.json"))
        return record

    def propose(self, identity, request):
        with self.sandboxes.lock:
            record, workspace = self.get(identity), self.workspace(identity)
            self.sandboxes.idle(workspace)
            current = self.sandboxes.files(workspace)
        seen, edits, diff = set(), [], []
        total = 0
        for edit in request.files:
            name = clean_path(edit.path)
            if name.casefold() in seen:
                raise UserError("A patch must name each file only once.")
            seen.add(name.casefold())
            if any(path.casefold() == name.casefold() and path != name for path in current):
                raise UserError("Use the existing filename with exactly the same letter case.")
            previous = current.get(name, b"")
            if digest(previous) != edit.expected_sha256:
                raise UserError("The project copy changed. Read it again before proposing an edit.")
            try:
                before = previous.decode("utf-8")
            except UnicodeError:
                raise UserError("Only UTF-8 text files can be edited here.") from None
            total += len(previous) + len(edit.content.encode("utf-8"))
            if total > 2 * 1024**2:
                raise UserError("Keep an edit preview below 2 MiB of before-and-after text.")
            edits.append({**edit.model_dump(), "path": name, "before": before, "existed": name in current})
            diff.extend(
                difflib.unified_diff(
                    before.splitlines(True),
                    edit.content.splitlines(True),
                    fromfile="a/" + name,
                    tofile="b/" + name,
                )
            )
        proposed = {**current, **{edit["path"]: edit["content"].encode("utf-8") for edit in edits}}
        decode_files(encode_files(proposed))
        patch = {
            "id": uid(),
            "project_id": record["project_id"],
            "repository_id": identity,
            "title": request.title,
            "created_at": now(),
            "status": "proposed",
            "files": edits,
            "diff": "".join(diff),
        }
        return self.save_patch(record, patch)

    def save_patch(self, repository, patch):
        repository = self.get(repository["id"])
        if (
            patch["project_id"] != repository["project_id"]
            or patch["repository_id"] != repository["id"]
            or len(patch["id"]) != 32
            or any(char not in "0123456789abcdef" for char in patch["id"])
        ):
            raise UserError("This edit does not belong to the selected code project.")
        path = checked_root(Path(repository["folder"]) / "patches" / (patch["id"] + ".json"))
        self.store.persist("repository_patch", patch, path)
        return patch

    def apply(self, patch_id, undo=False):
        with self.sandboxes.lock, self.store.transaction(flush=True):
            patch = self.store.get("repository_patch", patch_id)
            repository = self.get(patch["repository_id"])
            if patch["project_id"] != repository["project_id"]:
                raise UserError("This edit belongs to another project.")
            workspace = self.workspace(repository["id"])
            self.sandboxes.idle(workspace)
            if patch["status"] != ("applied" if undo else "proposed"):
                raise UserError("This edit is no longer in the expected state. Reload its preview.")
            files = self.sandboxes.files(workspace)
            for edit in patch["files"]:
                edit["path"] = clean_path(edit["path"])
                if (edit["path"] in files) != (True if undo else edit["existed"]):
                    raise UserError(
                        "A file was created or removed after this preview. Nothing was overwritten."
                    )
                expected = digest(edit["content"].encode()) if undo else edit["expected_sha256"]
                if digest(files.get(edit["path"], b"")) != expected:
                    raise UserError(
                        "A file changed after this preview. Nothing was overwritten; create a fresh edit."
                    )
            for edit in patch["files"]:
                if undo and not edit["existed"]:
                    files.pop(edit["path"], None)
                else:
                    files[edit["path"]] = (edit["before"] if undo else edit["content"]).encode()
            self.sandboxes.save_snapshot(workspace, files)
            patch.update(status="undone" if undo else "applied", updated_at=now())
            return self.save_patch(repository, patch)

    def task_input(self, config, project_id, context):
        record = self.get(config["source_id"], project_id)
        self.sandboxes.project(project_id)
        context.check()
        workspace = self.workspace(record["id"])
        files = self.sandboxes.files(workspace)
        limit = min(25, max(1, config.get("max_items", 20)))
        query = config.get("query", "").strip().casefold()
        rows = []
        for path, content in sorted(files.items()):
            context.check()
            text = content.decode("utf-8", errors="replace")
            sections = (
                [
                    (number, line[:1000])
                    for number, line in enumerate(text.splitlines(), 1)
                    if query in line.casefold()
                ]
                if query
                else [(1, text[:1000])]
            )
            for line, text in sections:
                citation = f"[Code {len(rows) + 1}]"
                rows.append(
                    {
                        "kind": "repository",
                        "id": record["id"],
                        "citation": citation,
                        "name": path,
                        "locator": f"Line {line} · code excerpt from saved snapshot",
                        "preview_only": True,
                        "text": text,
                        "sha256": digest(content),
                        "snapshot_id": workspace["current_snapshot"],
                        "source_url": f"/api/repositories/{record['id']}/source?path={quote(path, safe='')}&snapshot={workspace['current_snapshot']}",
                    }
                )
                if len(rows) >= limit:
                    break
            if len(rows) >= limit:
                break
        context.check()
        self.get(record["id"], project_id)
        return {
            "text": "\n\n".join(
                f"{row['citation']} {row['name']} — {row['locator']}\n{row['text']}" for row in rows
            ),
            "sources": rows,
        }

    def source(self, identity, path, snapshot=None):
        workspace = self.workspace(identity)
        snapshot = snapshot or workspace.get("current_snapshot")
        if not snapshot or len(snapshot) != 32 or any(char not in "0123456789abcdef" for char in snapshot):
            raise UserError("Choose an existing saved code snapshot.")
        name = clean_path(path)
        file = checked_root(Path(workspace["folder"]) / "snapshots" / snapshot / name)
        if not file.is_file() or file.stat().st_size > MAX_FILE:
            raise UserError("This source file is unavailable or too large.")
        with file.open("rb") as reader:
            content = reader.read(MAX_FILE + 1)
        if len(content) > MAX_FILE:
            raise UserError("This source file is too large.")
        return name, content
