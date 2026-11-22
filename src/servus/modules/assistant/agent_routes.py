from fastapi import APIRouter
from pydantic import BaseModel

from servus.modules.assistant.agents import AGENT_TOOLS, AgentDefinition


class Enabled(BaseModel):
    enabled: bool


class Confirmation(BaseModel):
    confirmation: str


def agents_router(service):
    router = APIRouter(prefix="/api/agents")

    @router.get("")
    def listing():
        return {"agents": service.list(), "tools": sorted(AGENT_TOOLS)}

    @router.post("", status_code=201)
    def create(request: AgentDefinition):
        return service.save(request)

    @router.put("/{agent_id}")
    def update(agent_id: str, request: AgentDefinition):
        service.store.get("agent", agent_id)
        return service.save(request, agent_id)

    @router.patch("/{agent_id}/enabled")
    def enable(agent_id: str, request: Enabled):
        return service.set_enabled(agent_id, request.enabled)

    @router.delete("/{agent_id}")
    def delete(agent_id: str, request: Confirmation):
        return service.delete(agent_id, request.confirmation)

    return router
