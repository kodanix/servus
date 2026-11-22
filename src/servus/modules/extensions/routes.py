from fastapi import APIRouter

from servus.modules.extensions.schemas import Confirmation, Connection, Enabled, Skill, Source


def extensions_router(service):
    router = APIRouter(prefix="/api/extensions")

    @router.get("")
    def catalogue():
        return {
            "skills": service.store.list("skill"),
            "connections": service.store.list("mcp_connection"),
            "approvals": service.store.list("extension_approval")[:100],
            "events": service.store.list("extension_event")[:100],
            "models": service.model_catalog(),
        }

    @router.post("/import")
    def install(request: Source):
        return service.install(request)

    @router.post("/skills")
    def create_skill(request: Skill):
        return service.save_skill(request)

    @router.put("/skills/{skill_id}")
    def update_skill(skill_id: str, request: Skill):
        return service.update_skill(skill_id, request)

    @router.post("/connections")
    def create_connection(request: Connection):
        return service.save_connection(request)

    @router.put("/connections/{connection_id}")
    def update_connection(connection_id: str, request: Connection):
        return service.update_connection(connection_id, request)

    @router.patch("/{kind}/{item_id}/enabled")
    def enabled(kind: str, item_id: str, request: Enabled):
        return service.set_enabled(kind, item_id, request.enabled)

    @router.get("/{kind}/{item_id}/deletion")
    def deletion_preview(kind: str, item_id: str):
        return service.deletion_preview(kind, item_id)

    @router.delete("/{kind}/{item_id}")
    def delete(kind: str, item_id: str, request: Confirmation):
        return service.delete(kind, item_id, request.confirmation)

    @router.get("/{kind}/{item_id}/document")
    def document(kind: str, item_id: str):
        return service.document(kind, item_id)

    @router.post("/connections/{connection_id}/discover")
    def discover(connection_id: str):
        return service.discover(connection_id)

    @router.post("/approvals/{approval_id}/confirm")
    def confirm(approval_id: str, request: Confirmation):
        return service.confirm(approval_id, request.confirmation)

    @router.post("/approvals/{approval_id}/reject")
    def reject(approval_id: str):
        return service.reject(approval_id)

    return router
