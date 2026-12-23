"""Generated image records, PNG metadata and project gallery relationships."""

import json
from datetime import datetime
from itertools import islice
from pathlib import Path

from PIL.PngImagePlugin import PngInfo

from servus.core.config import UserError
from servus.core.identity import now, uid
from servus.core.ports import Catalogue
from servus.modules.projects.repository import ProjectRepository


class ImageRepository:
    def __init__(self, store: Catalogue):
        self.store = store

    def list(self, project_id: str):
        project = self.store.get("project", project_id)
        favorites = set(project.get("favorite_ids", []))
        return [
            {**item, "favorite": item["id"] in favorites}
            for item in self.store.list("output")
            if item["project_id"] == project_id
        ]

    def recent(self, limit: int):
        """The newest pictures of every project, for the page that shows all files."""
        folders = {row["id"]: Path(row["folder"]) / "outputs" for row in self.store.list("project")}
        rows = sorted(self.store.list("output"), key=lambda row: row["created_at"], reverse=True)
        found = (
            row
            for row in rows
            if row["project_id"] in folders and (folders[row["project_id"]] / row["filename"]).is_file()
        )
        return list(islice(found, limit))

    def favorite(self, output_id: str, favorite: bool):
        with self.store.transaction(flush=True):
            output = self.store.get("output", output_id)
            project = self.store.get("project", output["project_id"])
            favorites = set(project.get("favorite_ids", []))
            if favorite:
                favorites.add(output_id)
            else:
                favorites.discard(output_id)
            ProjectRepository(self.store).update(project["id"], favorite_ids=sorted(favorites))
            return {**output, "favorite": favorite}

    def save(self, project_id: str, image, metadata: dict):
        with self.store.transaction(flush=True):
            project = self.store.get("project", project_id)
            output_id = uid()
            filename = f"{datetime.now().strftime('%Y%m%d-%H%M%S')}-{output_id[:8]}.png"
            folder = Path(project["folder"]) / "outputs"
            record = {
                **metadata,
                "id": output_id,
                "project_id": project_id,
                "filename": filename,
                "created_at": now(),
                "schema_version": 1,
            }
            pnginfo = PngInfo()
            pnginfo.add_text("servus", json.dumps(record, ensure_ascii=False))
            # Existing tools can still read the original metadata key.
            pnginfo.add_text("simpler", json.dumps(record, ensure_ascii=False))
            temporary = folder / (filename + ".tmp")
            image.save(temporary, format="PNG", pnginfo=pnginfo)
            project.update(image_count=project["image_count"] + 1, cover_id=output_id, updated_at=now())
            self.store.persist_many(
                [
                    ("output", record, (folder / filename).with_suffix(".json")),
                    ("project", project, Path(project["folder"]) / "project.json"),
                ],
                moves=[(temporary, folder / filename)],
            )
            return record

    def path(self, output_id: str):
        output = self.store.get("output", output_id)
        project = self.store.get("project", output["project_id"])
        folder = (Path(project["folder"]) / "outputs").resolve()
        path = (folder / output["filename"]).resolve()
        if path.parent != folder or not path.is_file():
            raise UserError("The image is no longer in its project folder.")
        return path
