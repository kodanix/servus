"""Permanent project removal with explicit ownership checks and model preservation."""

import json
import os
import shutil
import stat
from pathlib import Path

from servus.core.config import UserError
from servus.core.identity import uid
from servus.infrastructure.filesystem.atomic import write_json

OWNED_KINDS = (
    "project_file",
    "output",
    "dataset",
    "training",
    "automation_run",
    "job",
    "sandbox",
    "sandbox_run",
    "agent_run",
    "document",
    "task",
    "task_run",
    "task_source",
    "task_occurrence",
    "repository",
    "repository_patch",
    "mail_connection",
)


def linked(path):
    info = path.lstat()
    return stat.S_ISLNK(info.st_mode) or bool(
        getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
    )


class ProjectDeletion:
    def __init__(self, store, jobs):
        self.store, self.jobs = store, jobs
        self.sandboxes = None
        self.before_remove = None

    def checked_folder(self, project):
        raw = Path(project["folder"])
        folder = raw.resolve()
        data = self.store.settings.data_dir.resolve()
        if (
            not raw.is_absolute()
            or folder != raw
            or not folder.is_dir()
            or linked(raw)
            or folder == folder.parent
            or not folder.name.endswith(f"-{project['id'][:6]}")
            or folder.is_relative_to(data)
            or data.is_relative_to(folder)
            or self.store.settings.projects_dir.resolve().is_relative_to(folder)
        ):
            raise UserError("This folder cannot be safely deleted as a Servus project.")
        marker = folder / "project.json"
        try:
            if linked(marker):
                raise ValueError("Linked project marker")
            saved = json.loads(marker.read_text(encoding="utf-8"))
            if saved["id"] != project["id"] or Path(saved["folder"]).resolve() != folder:
                raise ValueError("Project identity mismatch")
        except (OSError, ValueError, KeyError, TypeError) as exc:
            raise UserError(
                "The project's project.json is missing or does not match. Nothing was deleted."
            ) from exc
        for other in self.store.list("project"):
            if other["id"] != project["id"]:
                other_folder = Path(other["folder"]).resolve()
                if other_folder.is_relative_to(folder) or folder.is_relative_to(other_folder):
                    raise UserError(
                        "These project folders overlap. Separate them before deleting either project."
                    )
        # Do not follow junctions, symlinks or other reparse points, including files.
        for root, directories, files in os.walk(folder, followlinks=False):
            for name in directories + files:
                if linked(Path(root) / name):
                    raise UserError(
                        "This project contains a linked file or folder. Remove the link before deleting; its target will be kept."
                    )
        return folder

    def model_paths(self, folder):
        models = []
        for kind in ("model", "text_model"):
            for model in self.store.list(kind):
                paths = {}
                for field in ("path", "config_path"):
                    if not model.get(field):
                        continue
                    path = Path(model[field]).resolve()
                    if path == folder:
                        raise UserError(
                            "A model uses the project folder itself. Move that model to a separate folder before deleting the project."
                        )
                    if path.is_relative_to(folder):
                        if not path.exists():
                            raise UserError(
                                f"Restore the missing files for {model['name']} before deleting this project."
                            )
                        paths[field] = path
                    elif folder.is_relative_to(path):
                        raise UserError(
                            "This project is inside an installed model folder. Move it outside the model before deleting."
                        )
                if paths:
                    models.append((kind, model, paths))
        return models

    def preview(self, project_id):
        with self.jobs.lock, self.store.lock:
            project = self.store.get("project", project_id)
            folder = self.checked_folder(project)
            models = self.model_paths(folder)
            if self.sandboxes:
                self.sandboxes.project_deletion_preview(project_id)
            return {
                "id": project_id,
                "name": project["name"],
                "folder": str(folder),
                "preserved_models": [model["name"] for _, model, _ in models],
                "counts": {
                    kind: sum(record.get("project_id") == project_id for record in self.store.list(kind))
                    for kind in OWNED_KINDS
                },
            }

    def preserve_models(self, models):
        # Complete every copy before changing catalogue paths or removing any project files.
        preserved = []
        preferences = next((r for r in self.store.list("settings") if r["id"] == "storage"), {})
        for kind, model, paths in models:
            shared = self.store.settings.data_dir / ("text-models" if kind == "text_model" else "models")
            shared = Path(preferences.get("text_root" if kind == "text_model" else "image_root", shared))
            shared.mkdir(parents=True, exist_ok=True)
            if linked(shared) or shared.resolve() != shared.absolute():
                raise UserError(
                    "The shared model folder is linked. Use a regular model library folder before deleting."
                )
            target = shared / f"preserved-{uid()}"
            target.mkdir()
            changes = {}
            for field, source in paths.items():
                destination = target / field / source.name
                destination.parent.mkdir(exist_ok=True)
                if source.is_dir():
                    shutil.copytree(source, destination)
                else:
                    shutil.copy2(source, destination)
                changes[field] = str(destination)
            preserved.append((kind, {**model, **changes}))
        for kind, record in preserved:
            self.store.put(kind, record)

    def delete(self, project_id, confirmation):
        with self.jobs.lock, self.store.lock:
            self.store.flush_files()
            project = self.store.get("project", project_id)
            if confirmation != project["name"]:
                raise UserError("Type the project's current name exactly to confirm permanent deletion.")
            # Imports may read local project paths, so wait for the entire serial worker.
            if any(job["status"] in {"queued", "running", "reconciling"} for job in self.store.list("job")):
                raise UserError("Wait for current work to finish, or stop it, before deleting a project.")
            folder = self.checked_folder(project)
            if self.sandboxes:
                self.sandboxes.delete_project_resources(project_id)
            workspace_ids = {r["id"] for r in self.store.list("sandbox") if r.get("project_id") == project_id}
            models = self.model_paths(folder)
            try:
                self.preserve_models(models)
            except OSError as exc:
                raise UserError(
                    "Could not copy the project's models to the shared library. Check free space and permissions. No project files were deleted."
                ) from exc
            # Recheck identity immediately before irreversible filesystem work.
            self.checked_folder(project)
            if self.before_remove:
                self.before_remove(project_id)
            try:
                for child in folder.iterdir():
                    if child.name == "project.json":
                        continue
                    if child.resolve().parent != folder or linked(child):
                        raise UserError(
                            "The project folder changed during deletion. Stop changing its files and try again."
                        )
                    if child.is_dir():
                        shutil.rmtree(child)
                    else:
                        child.unlink()
                (folder / "project.json").unlink()
                folder.rmdir()
            except OSError as exc:
                # Keep the catalogue and ownership marker so a partial failure is retryable.
                if folder.is_dir() and not linked(folder):
                    write_json(folder / "project.json", project)
                raise UserError(
                    "Some project files could not be removed. Close apps using this folder and retry. Shared models are safe; files already removed cannot be restored."
                ) from exc
            records = [("project", project_id)]
            for kind in OWNED_KINDS:
                records.extend(
                    (kind, record["id"])
                    for record in self.store.list(kind)
                    if record.get("project_id") == project_id
                )
            self.store.remove_records(records)
            for kind in ("chat", "agent", "mcp_connection"):
                for record in self.store.list(kind):
                    if kind == "chat" and record.get("web_project_id") == project_id:
                        record["web_project_id"] = None
                        self.store.persist("chat", record, Path(record["folder"]) / "chat.json")
                    if record.get("workspace_id") in workspace_ids:
                        record["workspace_id"] = None
                        if kind != "chat":
                            record["enabled"] = False
                        self.store.put(kind, record)
            return {"message": "Project permanently deleted. Shared models were kept."}
