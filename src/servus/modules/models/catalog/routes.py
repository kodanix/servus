from fastapi import APIRouter
from pydantic import Field

from servus.modules.chat.schemas import Strict


class Refresh(Strict):
    query: str = Field(default="", max_length=150)
    task: str = ""
    repos: list[str] = Field(default_factory=list, max_length=100)
    search: bool = False


class Preferences(Strict):
    auto_refresh: bool


class Install(Strict):
    repo: str = Field(max_length=200)
    token: str | None = Field(default=None, max_length=500, repr=False)


def catalog_router(catalog, imports):
    router = APIRouter(prefix="/api/catalog")

    @router.get("")
    def status():
        return catalog.status()

    @router.post("/refresh", status_code=202)
    def refresh(request: Refresh):
        return catalog.refresh(**request.model_dump())

    @router.put("/preferences")
    def preferences(request: Preferences):
        return catalog.configure(request.auto_refresh)

    @router.post("/install", status_code=202)
    def install(request: Install):
        record = catalog.record(request.repo)
        if record.get("runner") == "speech":
            return catalog.install_speech(record["repo"])
        return imports.install_catalogue(record, request.token)

    return router
