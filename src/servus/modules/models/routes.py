from fastapi import APIRouter, Query

from servus.core.contracts import JobResponse, ModelResponse
from servus.core.schemas import Record
from servus.modules.models.schemas import HubImport, HubSearchResult, HubSource, LocalImport


def models_router(store, library, imports):
    router = APIRouter(prefix="/api")

    @router.get("/models", response_model=list[ModelResponse], response_model_exclude_unset=True)
    def models():
        return store.list("model")

    @router.post("/models/{model_id}/labels", response_model=ModelResponse, response_model_exclude_unset=True)
    def refresh_labels(model_id: str):
        return library.refresh_labels(model_id)

    @router.get("/hub/search", response_model=list[HubSearchResult])
    def search(q: str = Query(default="", max_length=120)):
        return library.search(q)

    @router.post("/hub/inspect", response_model=Record)
    def inspect(request: HubSource):
        return library.inspect(request.source, request.token)

    @router.post(
        "/models/hub", response_model=JobResponse, response_model_exclude_unset=True, status_code=202
    )
    def import_hub(request: HubImport):
        return imports.start(request)

    @router.post(
        "/models/local", response_model=JobResponse, response_model_exclude_unset=True, status_code=202
    )
    def import_local(request: LocalImport):
        return imports.start(request, local=True, title="Adding local model")

    return router
