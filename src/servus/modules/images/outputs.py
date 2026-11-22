"""Bounded project image selection, export and durable permanent deletion."""

import json
import tempfile
import zipfile
from pathlib import Path

from servus.core.config import UserError
from servus.core.identity import now
from servus.modules.images.repository import ImageRepository
from servus.modules.projects.deletion import linked
from servus.modules.projects.repository import ProjectRepository


class OutputActions:
    def __init__(self, store, jobs):
        self.store, self.jobs = store, jobs

    def selected(self, project_id, ids, files=False):
        project = self.store.get("project", project_id)
        records = [self.store.get("output", ident) for ident in ids]
        if any(r["project_id"] != project_id for r in records):
            raise UserError("Every selected image must belong to this project. Nothing was changed.")
        paths = []
        if files:
            root = Path(project["folder"])
            folder = root / "outputs"
            if (
                not root.is_absolute()
                or root.resolve() != root
                or folder.resolve() != folder
                or not folder.is_dir()
            ):
                raise UserError("The project's image folder has moved or contains a link.")
            try:
                marker = root / "project.json"
                if linked(marker) or json.loads(marker.read_text(encoding="utf-8"))["id"] != project_id:
                    raise ValueError("Identity mismatch")
            except (OSError, ValueError, KeyError) as exc:
                raise UserError("The project marker does not match. No files were changed.") from exc
            for record in records:
                path = folder / record["filename"]
                if path.name != record["filename"] or path.suffix != ".png" or path.resolve() != path:
                    raise UserError("A selected image has an unsafe path. No files were changed.")
                for candidate in (path, path.with_suffix(".json")):
                    if candidate.exists() and (linked(candidate) or not candidate.is_file()):
                        raise UserError("A selected image or metadata file is linked. No files were changed.")
                paths.append(path)
            # Registered model assets always belong to the model library, even if imported in place.
            for kind in ("model", "text_model"):
                for model in self.store.list(kind):
                    for field in ("path", "config_path"):
                        if model.get(field):
                            model_path = Path(model[field]).resolve()
                            if any(
                                p.is_relative_to(model_path)
                                or p.with_suffix(".json").is_relative_to(model_path)
                                for p in paths
                            ):
                                raise UserError(
                                    "A selected file is used by an installed model. Its files were kept."
                                )
        return project, records, paths

    def favorite(self, project_id, request):
        with self.jobs.lock, self.store.lock:
            project, records, _ = self.selected(project_id, request.ids)
            favorites = set(project.get("favorite_ids", []))
            favorites = favorites | set(request.ids) if request.favorite else favorites - set(request.ids)
            ProjectRepository(self.store).update(project_id, favorite_ids=sorted(favorites))
            return {"updated_ids": [r["id"] for r in records]}

    def delete(self, project_id, request):
        with self.jobs.lock, self.store.lock:
            if request.confirmation != f"DELETE {len(request.ids)}":
                raise UserError("Type the displayed image count exactly to confirm permanent deletion.")
            if any(
                j.get("project_id") == project_id and j["status"] in {"queued", "running"}
                for j in self.store.list("job")
            ):
                raise UserError("Wait for this project's work to finish before deleting images.")
            self.store.flush_files()
            project, records, paths = self.selected(project_id, request.ids, files=True)
            removed = set(request.ids)
            remaining = [r for r in ImageRepository(self.store).list(project_id) if r["id"] not in removed]
            project.update(
                image_count=len(remaining),
                cover_id=remaining[0]["id"] if remaining else None,
                favorite_ids=[i for i in project.get("favorite_ids", []) if i not in removed],
                updated_at=now(),
            )
            updates = [("project", project, Path(project["folder"]) / "project.json")]
            for kind in ("automation_run", "job"):
                for record in self.store.list(kind):
                    if record.get("project_id") != project_id:
                        continue
                    if removed.intersection(record.get("output_ids", [])):
                        record["deleted_output_ids"] = sorted(
                            set(record.get("deleted_output_ids", [])) | (removed & set(record["output_ids"]))
                        )
                        record["output_ids"] = [i for i in record["output_ids"] if i not in removed]
                        if isinstance(record.get("result"), dict) and "output_ids" in record["result"]:
                            record["result"]["output_ids"] = [
                                i for i in record["result"]["output_ids"] if i not in removed
                            ]
                        mirror = Path(record["folder"]) / "run.json" if kind == "automation_run" else None
                        updates.append((kind, record, mirror))
            self.store.persist_many(
                updates,
                remove=[("output", ident) for ident in removed],
                delete_files=[p for path in paths for p in (path, path.with_suffix(".json"))],
                flush=False,
            )
            pending = False
            try:
                self.store.flush_files()
            except (OSError, UserError):
                pending = True
            return {
                "deleted_ids": request.ids,
                "cleanup_pending": pending,
                "message": "Images removed. Some files are still in use; close them and restart Servus to finish cleanup."
                if pending
                else f"Deleted {len(records)} images and their settings files.",
            }

    def export(self, project_id, request):
        archive = tempfile.TemporaryFile()
        try:
            with self.jobs.lock, self.store.lock:
                project, records, paths = self.selected(project_id, request.ids, files=True)
                if any(not p.is_file() for p in paths):
                    raise UserError("A selected image is missing. Refresh the gallery before downloading.")
                if sum(p.stat().st_size for p in paths) > 512 * 1024**2:
                    raise UserError("Choose fewer images: one ZIP download can contain up to 512 MiB.")
                with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_STORED, allowZip64=True) as zipped:
                    for record, path in zip(records, paths, strict=True):
                        zipped.write(path, path.name)
                        zipped.writestr(
                            path.with_suffix(".json").name,
                            json.dumps(
                                {**record, "favorite": record["id"] in project.get("favorite_ids", [])},
                                indent=2,
                                ensure_ascii=False,
                            ),
                        )
                    zipped.writestr(
                        "selection.json",
                        json.dumps(
                            {"project": project["name"], "exported_at": now(), "images": request.ids},
                            indent=2,
                        ),
                    )
            archive.seek(0)

            def stream():
                try:
                    while chunk := archive.read(1024 * 1024):
                        yield chunk
                finally:
                    archive.close()

            return stream()
        except BaseException:
            archive.close()
            raise
