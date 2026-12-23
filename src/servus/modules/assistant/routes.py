from fastapi import APIRouter

from servus.modules.assistant.image_setup import starter_choices
from servus.modules.assistant.schemas import Decision, MCPUpdate, MemoryText
from servus.modules.chat.schemas import HubModel
from servus.runtime.recovery import import_payload


def assistant_router(tools, settings, text_models, jobs, extensions=None):
    router = APIRouter(prefix="/api/assistant")

    @router.get("")
    def status():
        return {**settings.status(), "tool_count": len(tools.tools)}

    @router.post("/setup", status_code=202)
    def setup():
        starter = settings.starter()
        request = HubModel(source=starter["source"], filename=starter.get("filename"))
        with jobs.lock:
            installed = next(
                (m for m in tools.store.list("text_model") if m.get("repo") == starter["repo"]), None
            )
            if installed:
                if extensions:
                    extensions.starter_skill(installed["id"])
                return {"installed": True, "model": installed}
            active = next(
                (
                    j
                    for j in tools.store.list("job")
                    if j.get("title") == "Setting up the default assistant"
                    and j["status"] in {"queued", "running"}
                ),
                None,
            )
            if active:
                return active

            def install(context):
                model = text_models.import_hub(request, context)
                if extensions:
                    extensions.starter_skill(model["id"])
                return model

            return jobs.submit(
                "text-download",
                "Setting up the default assistant",
                install,
                payload=import_payload(request, starter=True),
            )

    @router.get("/picture-models")
    def picture_models():
        gpu = (tools.insights.hardware.profile().get("gpu") or {}).get("total_bytes")
        return starter_choices(gpu, tools.store.list("model"))

    @router.get("/tools")
    def catalogue():
        return tools.definitions()

    @router.get("/events")
    def events():
        return tools.store.list("tool_event")[:100]

    @router.put("/mcp")
    def configure_mcp(request: MCPUpdate):
        return settings.update(request.enabled)

    @router.post("/mcp/token")
    def rotate_token():
        return settings.rotate()

    @router.get("/approvals")
    def approvals():
        return tools.store.list("approval")[:100]

    @router.post("/approvals/{approval_id}/confirm")
    def confirm(approval_id: str, request: Decision):
        return tools.confirm_deletion(approval_id, request.confirmation)

    @router.post("/approvals/{approval_id}/reject")
    def reject(approval_id: str):
        return tools.reject_deletion(approval_id)

    return router


def memory_router(memories):
    router = APIRouter(prefix="/api/memories")

    @router.get("")
    def listed():
        return memories.list()

    @router.post("", status_code=201)
    def add(request: MemoryText):
        return memories.add(request.text)

    @router.delete("/{memory_id}")
    def remove(memory_id: str):
        return memories.remove(memory_id)

    return router
