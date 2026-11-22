from fastapi import APIRouter, Response

from servus.modules.sandboxes.schemas import (
    ConfigureWorkspace,
    ConfirmDelete,
    CreateWorkspace,
    FileWrite,
    RunRequest,
)


def sandbox_router(service):
    router = APIRouter(prefix="/api/sandboxes")

    @router.get("/capabilities")
    def capabilities():
        return service.capabilities()

    @router.get("")
    def workspaces(project_id: str | None = None):
        return service.list(project_id)

    @router.post("", status_code=201)
    def create(request: CreateWorkspace):
        return service.create(request)

    @router.post("/reconcile")
    def reconcile():
        service.reconcile()
        return {"reconciled": True}

    @router.get("/{workspace_id}")
    def get(workspace_id: str):
        return service.get(workspace_id)

    @router.patch("/{workspace_id}")
    def configure(workspace_id: str, request: ConfigureWorkspace):
        return service.configure(workspace_id, request)

    @router.get("/{workspace_id}/file")
    def read_file(workspace_id: str, path: str):
        return service.read_file(workspace_id, path)

    @router.put("/{workspace_id}/file")
    def write_file(workspace_id: str, request: FileWrite):
        return service.write_file(workspace_id, request)

    @router.post("/{workspace_id}/prepare", status_code=202)
    def prepare(workspace_id: str):
        return service.prepare(workspace_id)

    @router.post("/{workspace_id}/run", status_code=202)
    def run(workspace_id: str, request: RunRequest):
        return service.execute(workspace_id, request)

    @router.post("/{workspace_id}/stop")
    def stop(workspace_id: str):
        return service.stop(workspace_id)

    @router.get("/{workspace_id}/runs")
    def runs(workspace_id: str):
        return service.runs(workspace_id)

    @router.get("/{workspace_id}/export")
    def export(workspace_id: str):
        return Response(service.export(workspace_id), media_type="application/zip", headers={"Content-Disposition": "attachment; filename=servus-workspace.zip"})

    @router.post("/{workspace_id}/delete")
    def delete(workspace_id: str, request: ConfirmDelete):
        return service.delete(workspace_id, request.confirmation)

    return router
