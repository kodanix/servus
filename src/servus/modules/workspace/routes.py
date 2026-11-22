"""Local HTTP controls for runtime, Activity, benchmarks and portable storage."""

from fastapi import APIRouter
from pydantic import Field

from servus.core.contracts import JobResponse, RuntimeResponse
from servus.modules.chat.schemas import Strict
from servus.modules.insights.model_benchmark import Benchmark, CompareConfigurations


class RuntimePreferences(Strict):
    idle_minutes: int = Field(ge=0, le=240)


class Retry(Strict):
    token: str | None = Field(default=None, max_length=500, repr=False)


class Backup(Strict):
    destination: str = Field(min_length=1, max_length=1000)
    include_models: bool = False


class Destination(Strict):
    destination: str = Field(min_length=1, max_length=1000)


class Restore(Destination):
    source: str = Field(min_length=1, max_length=1000)


class Confirm(Strict):
    confirmation: str


def operations_router(store, jobs, runtime, benchmarks, files, residency=None, chats=None, text_models=None):
    router = APIRouter(prefix="/api")

    @router.get("/runtime", response_model=RuntimeResponse, response_model_exclude_unset=True)
    def status():
        # Match the service's jobs -> runtime lock order during a selection change.
        with jobs.lock:
            return {**runtime.status(), "chat_focus": residency.status() if residency else None}

    @router.put("/runtime/preferences")
    def preferences(request: RuntimePreferences):
        runtime.configure(request.idle_minutes)
        return status()

    @router.post("/runtime/unload")
    def unload():
        with jobs.lock:
            runtime.unload()
            if residency:
                residency.pause()
            return status()

    @router.post("/runtime/restart")
    def restart():
        with jobs.lock:
            runtime.unload(force=True)
            if residency:
                residency.pause()
            return status()

    @router.get("/activity", response_model=list[JobResponse], response_model_exclude_unset=True)
    def activity():
        return jobs.list(300, include_retry=True)

    @router.post(
        "/jobs/{job_id}/retry", response_model=JobResponse, response_model_exclude_unset=True, status_code=202
    )
    def retry(job_id: str, request: Retry):
        return jobs.retry(job_id, request.token)

    @router.post("/jobs/{job_id}/open")
    def open_result(job_id: str):
        return jobs.open_result(job_id)

    @router.get("/benchmarks")
    def results():
        return sorted(store.list("benchmark"), key=lambda r: r["created_at"], reverse=True)[:50]

    @router.post("/benchmarks", status_code=202)
    def benchmark(request: Benchmark):
        return benchmarks.start(request)

    @router.post("/benchmarks/compare", status_code=202)
    def compare(request: CompareConfigurations):
        return benchmarks.compare(request)

    @router.post("/benchmarks/{benchmark_id}/chats/{chat_id}")
    def apply_benchmark(benchmark_id: str, chat_id: str):
        return benchmarks.apply(benchmark_id, chat_id, chats, text_models)

    @router.get("/backups")
    def backups():
        return {
            "backups": store.list("backup"),
            "moves": store.list("library_move"),
            "image_root": str(files.library.root),
            "text_root": str(files.text_models.root),
            "maintenance": jobs.maintenance,
        }

    @router.post("/backups", status_code=202)
    def backup(request: Backup):
        return files.backup(request.destination, request.include_models)

    @router.post("/backups/restore", status_code=202)
    def restore(request: Restore):
        return files.restore(request.source, request.destination)

    @router.post("/storage/move/preview")
    def move_preview(request: Destination):
        return files.move_preview(request.destination)

    @router.post("/storage/move", status_code=202)
    def move(request: Destination):
        return files.move(request.destination)

    @router.post("/storage/moves/{move_id}/cleanup", status_code=202)
    def cleanup(move_id: str, request: Confirm):
        return files.delete_old(move_id, request.confirmation)

    return router
