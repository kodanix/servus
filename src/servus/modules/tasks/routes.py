from urllib.parse import quote

from fastapi import APIRouter, Response

from servus.modules.tasks.schemas import DeleteTask, FolderGrant, RunTask, SaveChatTask, TaskDefinition
from servus.modules.tasks.templates import TEMPLATES


def task_router(tasks):
    router = APIRouter(prefix="/api/tasks", tags=["tasks"])

    @router.get("/templates")
    def templates():
        return TEMPLATES

    @router.get("")
    def listing(project_id: str | None = None):
        return tasks.list(project_id)

    @router.post("", status_code=201)
    def create(request: TaskDefinition):
        return tasks.save(request)

    @router.post("/from-chat", status_code=201)
    def from_chat(request: SaveChatTask):
        return tasks.from_chat(request)

    @router.get("/sources")
    def sources(project_id: str):
        return [record for record in tasks.store.list("task_source") if record["project_id"] == project_id]

    @router.post("/folders", status_code=201)
    def folder(request: FolderGrant):
        return tasks.authorize_folder(request)

    @router.post("/sources/{source_id}/revoke")
    def revoke(source_id: str):
        return tasks.revoke_source(source_id)

    @router.get("/runs")
    def runs(task_id: str | None = None, project_id: str | None = None):
        return [
            {
                **{key: value for key, value in run.items() if key not in {"snapshot", "result", "sources"}},
                "result_preview": (run.get("result") or {}).get("text", "")[:200],
                "source_count": len(run.get("sources", [])),
            }
            for run in tasks.runs(task_id, project_id)
        ]

    @router.get("/runs/{run_id}")
    def run(run_id: str):
        return tasks.get_run(run_id)

    @router.post("/runs/{run_id}/cancel")
    def cancel(run_id: str):
        return tasks.cancel(run_id)

    @router.post("/runs/{run_id}/retry", status_code=202)
    def retry(run_id: str):
        return tasks.retry_run(run_id)

    @router.get("/runs/{run_id}/export")
    def export(run_id: str, format: str = "md"):
        data, media, filename = tasks.export_result(run_id, format)
        return Response(
            data,
            media_type=media,
            headers={"Content-Disposition": "attachment; filename*=UTF-8''" + quote(filename, safe="")},
        )

    @router.get("/{task_id}")
    def get(task_id: str):
        return tasks.get(task_id)

    @router.put("/{task_id}")
    def save(task_id: str, request: TaskDefinition):
        return tasks.save(request, task_id)

    @router.post("/{task_id}/run", status_code=202)
    def start(task_id: str, request: RunTask | None = None):
        return tasks.run(task_id, request)

    @router.post("/{task_id}/remove")
    def remove(task_id: str, request: DeleteTask):
        return tasks.remove(task_id, request.confirmation)

    return router
