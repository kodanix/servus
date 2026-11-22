"""Project application actions; all callers share locking and lifecycle rules."""

from servus.core.ports import Catalogue, JobScheduler
from servus.modules.projects.deletion import ProjectDeletion
from servus.modules.projects.policies import require_idle
from servus.modules.projects.repository import ProjectRepository


class Projects:
    def __init__(self, store: Catalogue, jobs: JobScheduler):
        self.store, self.jobs = store, jobs
        self.repository = ProjectRepository(store)
        self.deletion = ProjectDeletion(store, jobs)

    def list(self):
        return sorted(self.store.list("project"), key=lambda p: p["created_at"], reverse=True)

    def create(self, request):
        return self.repository.create(
            request.name, request.parent_folder, template_id=request.template_id, brief=request.brief
        )

    def update(self, project_id, request):
        with self.jobs.lock:
            if request.archived:
                require_idle(project_id, self.store.list("job"))
            return self.repository.update(project_id, **request.model_dump(exclude_none=True))

    def save_draft(self, project_id, request):
        return self.repository.update(project_id, draft=request.model_dump())

    def open_folder(self, project_id):
        from pathlib import Path

        from servus.infrastructure.desktop.paths import open_folder

        open_folder(Path(self.store.get("project", project_id)["folder"]))
        return {"message": "Folder opened"}
