"""Project records and their portable JSON mirror."""

import re
from pathlib import Path

from servus.core.config import UserError
from servus.core.identity import now, uid
from servus.core.ports import Catalogue
from servus.core.project_templates import ProjectTemplateID
from servus.modules.projects.templates import get_template


class ProjectRepository:
    def __init__(self, store: Catalogue):
        self.store = store

    def create(
        self,
        name: str,
        parent_folder: str | None = None,
        *,
        template_id: ProjectTemplateID = "text-to-image",
        brief: str = "",
    ):
        template = get_template(template_id)
        project_id = uid()
        slug = re.sub(r"[^\w\- ]", "", name, flags=re.UNICODE).strip(" .")[:60] or "Project"
        # A suffix also avoids reserved Windows filenames and collisions.
        parent = (
            Path(parent_folder).expanduser().resolve() if parent_folder else self.store.settings.projects_dir
        )
        if not parent.is_dir():
            raise UserError("Choose an existing parent folder.")
        folder = parent / f"{slug}-{project_id[:6]}"
        folder.mkdir()
        (folder / "outputs").mkdir()
        for item in template.folders:
            (folder / item.path).mkdir(parents=True, exist_ok=True)
        project = {
            "id": project_id,
            "name": name,
            "folder": str(folder),
            "created_at": now(),
            "updated_at": now(),
            "image_count": 0,
            "cover_id": None,
            "draft": {},
            "archived": False,
            "favorite_ids": [],
            "schema_version": 1,
            "template_id": template.id,
            "brief": brief.strip(),
        }
        return self.store.persist("project", project, folder / "project.json")

    def update(self, project_id: str, **changes):
        with self.store.transaction(flush=True):
            project = self.store.get("project", project_id)
            project.update(changes, updated_at=now())
            self.store.persist("project", project, Path(project["folder"]) / "project.json")
            return project
