from fastapi import APIRouter

from servus.modules.connections.schemas import ConnectionDelete, ConnectionEnabled, MailConnection


def connections_router(connections):
    router = APIRouter(prefix="/api/connections")

    @router.get("")
    def list_connections(project_id: str):
        return connections.list(project_id)

    @router.get("/capabilities")
    def capabilities():
        return {
            "credentials": connections.vault.status(),
            "kind": "imap",
            "access": "read-only",
            "tls_required": True,
        }

    @router.post("", status_code=201)
    def create(request: MailConnection):
        return connections.create(request)

    @router.patch("/{identity}")
    def configure(identity: str, request: ConnectionEnabled):
        return connections.configure(identity, request.enabled)

    @router.post("/{identity}/test", status_code=202)
    def test(identity: str):
        return connections.test(identity)

    @router.delete("/{identity}")
    def delete(identity: str, request: ConnectionDelete):
        return connections.delete(identity, request.confirmation)

    return router
