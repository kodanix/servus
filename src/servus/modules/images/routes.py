from fastapi import APIRouter, Query
from fastapi.responses import FileResponse

from servus.core.contracts import JobResponse, OutputResponse
from servus.modules.images.schemas import FavoriteUpdate, GenerateRequest


def images_router(generation, images):
    router = APIRouter(prefix="/api")

    @router.get(
        "/projects/{project_id}/outputs",
        response_model=list[OutputResponse],
        response_model_exclude_unset=True,
    )
    def outputs(project_id: str):
        return images.list(project_id)

    @router.get("/images", response_model=list[OutputResponse], response_model_exclude_unset=True)
    def recent(limit: int = Query(default=60, ge=1, le=300)):
        return images.recent(limit)

    @router.get("/images/{output_id}")
    def image(output_id: str, download: bool = False):
        path = images.path(output_id)
        return FileResponse(path, media_type="image/png", filename=path.name if download else None)

    @router.put(
        "/outputs/{output_id}/favorite", response_model=OutputResponse, response_model_exclude_unset=True
    )
    def favorite(output_id: str, request: FavoriteUpdate):
        return images.favorite(output_id, request.favorite)

    @router.post(
        "/projects/{project_id}/generate",
        response_model=JobResponse,
        response_model_exclude_unset=True,
        status_code=202,
    )
    def generate(project_id: str, request: GenerateRequest):
        return generation.start(project_id, request)

    return router
