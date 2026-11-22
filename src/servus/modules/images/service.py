"""Image generation use cases, independent of HTTP or assistant tool inputs."""

from pathlib import Path

from servus.core.config import UserError
from servus.core.ports import Catalogue, ImageEngine, JobScheduler
from servus.modules.images.policies import validate_generation
from servus.modules.projects.policies import require_active
from servus.modules.projects.repository import ProjectRepository


class Generation:
    def __init__(self, store: Catalogue, jobs: JobScheduler, engine: ImageEngine):
        self.store, self.jobs, self.engine = store, jobs, engine
        self.projects = ProjectRepository(store)

    def check(self, project_id, request, *, require_files=False):
        project = self.store.get("project", project_id)
        require_active(project)
        model = self.store.get("model", request.model_id)
        lora = self.store.get("model", request.lora_id) if request.lora_id else None
        validate_generation(project, model, lora)
        if require_files and any(not Path(item["path"]).exists() for item in (model, lora) if item):
            raise UserError("A selected model has moved. Import it again from its new location.")
        return project

    def configure(self, project_id, request):
        with self.jobs.lock:
            self.check(project_id, request)
            return self.projects.update(project_id, draft=request.model_dump())

    def start(self, project_id, request, *, retry_payload=None):
        with self.jobs.lock:
            self.check(project_id, request)
            if retry_payload is None:
                self.projects.update(project_id, draft=request.model_dump())
            return self.jobs.submit(
                "generate",
                "Retrying image generation" if retry_payload is not None else "Generating images",
                lambda context: self.engine.generate(project_id, request, context),
                project_id,
                payload=retry_payload or {"project_id": project_id, "request": request.model_dump()},
            )
