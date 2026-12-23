from fastapi import APIRouter

from servus.modules.providers.schemas import (
    ConfirmDelete,
    Connection,
    ConnectService,
    CreateConnection,
    Enabled,
    ReplaceKey,
)
from servus.modules.providers.services import SERVICES


def providers_router(providers):
    router = APIRouter(prefix="/api/providers")

    @router.get("")
    def list_connections():
        return {"connections": providers.list(), "vault": providers.vault.status()}

    @router.get("/services")
    def services():
        return SERVICES

    @router.post("/connect", status_code=201)
    def connect(request: ConnectService):
        return providers.connect(request)

    @router.get("/models")
    def models():
        return providers.models()

    @router.get("/usage")
    def usage(connection_id: str | None = None):
        return providers.usage(connection_id)

    @router.post("", status_code=201)
    def create(request: CreateConnection):
        return providers.create(request)

    @router.put("/{connection_id}")
    def update(connection_id: str, request: Connection):
        return providers.update(connection_id, request)

    @router.post("/{connection_id}/verify")
    def verify(connection_id: str):
        return providers.verify(connection_id)

    @router.patch("/{connection_id}/enabled")
    def enabled(connection_id: str, request: Enabled):
        return providers.enabled(connection_id, request.enabled)

    @router.put("/{connection_id}/key")
    def key(connection_id: str, request: ReplaceKey):
        return providers.replace_key(connection_id, request)

    @router.delete("/{connection_id}/key")
    def remove_key(connection_id: str):
        return providers.remove_key(connection_id)

    @router.post("/{connection_id}/delete")
    def delete(connection_id: str, request: ConfirmDelete):
        return providers.delete(connection_id, request.confirmation)

    return router
