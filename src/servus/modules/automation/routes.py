import json

from fastapi import APIRouter, Response

from servus.modules.automation.schemas import Organization, Workflow
from servus.modules.models.organization import organize_model


def automation_router(service):
    router = APIRouter(prefix="/api")

    @router.get("/automations")
    def workflows():
        return [item for item in service.store.list("workflow") if not item.get("archived")]

    @router.post("/automations", status_code=201)
    def create(request: Workflow):
        if "dedicated_environment" not in request.model_fields_set:
            request = request.model_copy(update={"dedicated_environment": True})
        return service.save(request)

    @router.post("/automations/preview")
    def preview(request: Workflow):
        return service.preview(request)

    @router.get("/automations/runs")
    def runs(workflow_id: str | None = None):
        return service.runs(workflow_id)

    @router.get("/automations/runs/{run_id}")
    def run(run_id: str):
        return service.get_run(run_id)

    @router.post("/automations/runs/{run_id}/cancel")
    def cancel(run_id: str):
        return service.cancel(run_id)

    @router.post("/automations/runs/{run_id}/resume", status_code=202)
    def resume(run_id: str):
        return service.resume(run_id)

    @router.put("/automations/{workflow_id}")
    def save(workflow_id: str, request: Workflow):
        return service.save(request, workflow_id)

    @router.post("/automations/{workflow_id}/archive")
    def archive(workflow_id: str):
        return service.archive(workflow_id)

    @router.post("/automations/{workflow_id}/run", status_code=202)
    def start(workflow_id: str):
        return service.start(workflow_id)

    @router.get("/automations/{workflow_id}/environment")
    def environment(workflow_id: str):
        return service.environments.describe(service.store.get("workflow", workflow_id))

    @router.get("/automations/{workflow_id}/export")
    def export(workflow_id: str):
        record = service.store.get("workflow", workflow_id)
        graph = service.definition(record).model_dump()
        if graph["dedicated_environment"]:
            for node in graph["nodes"]:
                for key in ("project_id", "workspace_id"):
                    if key in node["config"]:
                        node["config"][key] = ""
        content = json.dumps(graph, indent=2)
        return Response(
            content,
            media_type="application/json",
            headers={"Content-Disposition": f'attachment; filename="servus-workflow-{workflow_id}.json"'},
        )

    @router.patch("/models/{model_id}/organization")
    def organization(model_id: str, request: Organization):
        return organize_model(service.store, model_id, request.labels, request.collections)

    return router
