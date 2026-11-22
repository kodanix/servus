from fastapi import APIRouter

from servus.core.contracts import ProjectResponse, ProjectTemplateResponse
from servus.core.schemas import Message, Record
from servus.modules.images.schemas import DraftRequest
from servus.modules.projects.schemas import ProjectCreate, ProjectDelete, ProjectUpdate
from servus.modules.projects.templates import TEMPLATES


def projects_router(service):
    router = APIRouter(prefix="/api")

    @router.get("/projects/templates", response_model=list[ProjectTemplateResponse])
    def project_templates():
        return TEMPLATES

    @router.get("/projects", response_model=list[ProjectResponse], response_model_exclude_unset=True)
    def projects():
        return service.list()

    @router.post(
        "/projects", response_model=ProjectResponse, response_model_exclude_unset=True, status_code=201
    )
    def create_project(request: ProjectCreate):
        return service.create(request)

    @router.patch("/projects/{project_id}", response_model=ProjectResponse, response_model_exclude_unset=True)
    def update_project(project_id: str, request: ProjectUpdate):
        # Share the submission lock so archiving cannot race a new generation.
        return service.update(project_id, request)

    @router.put(
        "/projects/{project_id}/draft", response_model=ProjectResponse, response_model_exclude_unset=True
    )
    def save_draft(project_id: str, request: DraftRequest):
        return service.save_draft(project_id, request)

    @router.get("/projects/{project_id}/deletion", response_model=Record)
    def deletion_preview(project_id: str):
        return service.deletion.preview(project_id)

    @router.delete("/projects/{project_id}", response_model=Message)
    def delete_project(project_id: str, request: ProjectDelete):
        return service.deletion.delete(project_id, request.confirmation)

    @router.post("/projects/{project_id}/open-folder", response_model=Message)
    def open_folder(project_id: str):
        return service.open_folder(project_id)

    return router
