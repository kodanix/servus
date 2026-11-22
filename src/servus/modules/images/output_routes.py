"""HTTP adapters for bulk image actions and streamed exports."""

from fastapi import APIRouter
from fastapi.responses import StreamingResponse

from servus.modules.images.outputs import OutputActions
from servus.modules.images.schemas import Delete, Favorites, Selection


def output_actions_router(store, jobs):
    service = OutputActions(store, jobs)
    router = APIRouter(prefix="/api/projects/{project_id}/outputs")

    @router.put("/favorites")
    def favorite(project_id: str, request: Favorites):
        return service.favorite(project_id, request)

    @router.post("/delete")
    def delete(project_id: str, request: Delete):
        return service.delete(project_id, request)

    @router.post("/export")
    def export(project_id: str, request: Selection):
        return StreamingResponse(
            service.export(project_id, request),
            media_type="application/zip",
            headers={"Content-Disposition": 'attachment; filename="servus-images.zip"'},
        )

    return router
