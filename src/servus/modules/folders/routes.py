from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field


class ShareFolder(BaseModel):
    model_config = ConfigDict(extra="forbid")
    path: str = Field(min_length=1, max_length=1000)


class FolderDecision(BaseModel):
    model_config = ConfigDict(extra="forbid")
    allow: bool


def folder_router(folders):
    """Only a person using Servus reaches these routes; the assistant has no way to call them."""
    router = APIRouter(prefix="/api/folders")

    @router.get("")
    def list_folders():
        return folders.list()

    @router.post("", status_code=201)
    def share(request: ShareFolder):
        return folders.share(request.path)

    @router.delete("/{identity}")
    def unshare(identity: str):
        return folders.unshare(identity)

    @router.get("/requests")
    def requests(chat_id: str | None = None):
        return folders.requests(chat_id)

    @router.post("/requests/{identity}")
    def decide(identity: str, request: FolderDecision):
        return folders.decide(identity, request.allow)

    return router
