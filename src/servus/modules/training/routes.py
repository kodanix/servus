from pathlib import Path

from fastapi import APIRouter
from fastapi.responses import FileResponse

from servus.core.config import UserError
from servus.infrastructure.desktop.paths import open_folder as open_directory
from servus.modules.training.schemas import CaptionUpdate, DatasetCreate, TrainingCreate
from servus.modules.training.service import capabilities


def training_router(training):
    router = APIRouter(prefix="/api/training")

    @router.get("/capabilities")
    def status():
        return capabilities()

    @router.get("/datasets")
    def datasets(project_id: str):
        return [item for item in training.store.list("dataset") if item["project_id"] == project_id]

    @router.post("/datasets", status_code=201)
    def create_dataset(request: DatasetCreate):
        with training.jobs.lock, training.store.lock:
            return training.datasets.create(request)

    @router.put("/datasets/{dataset_id}/captions")
    def captions(dataset_id: str, request: CaptionUpdate):
        with training.jobs.lock, training.store.lock:
            return training.datasets.captions(dataset_id, request.captions)

    @router.get("/datasets/{dataset_id}/images/{item_id}")
    def image(dataset_id: str, item_id: str):
        return FileResponse(
            training.datasets.image_path(dataset_id, item_id, thumbnail=True), media_type="image/jpeg"
        )

    @router.get("/runs")
    def runs(project_id: str | None = None):
        return training.list(project_id)

    @router.post("/runs", status_code=202)
    def start(request: TrainingCreate):
        return training.start(request)

    @router.get("/runs/{run_id}")
    def run(run_id: str):
        return training.get(run_id)

    @router.post("/runs/{run_id}/cancel")
    def cancel(run_id: str):
        record = training.get(run_id)
        if record["status"] not in {"running", "queued"}:
            raise UserError("This training run has already finished.")
        return training.jobs.cancel(record["job_id"])

    @router.get("/runs/{run_id}/weights")
    def weights(run_id: str):
        record = training.get(run_id)
        folder = Path(record["folder"]).resolve()
        path = Path(record.get("checkpoint_path") or folder / "missing").resolve()
        if path.parent != folder or path.suffix != ".safetensors" or not path.is_file():
            raise UserError("This run has no saved weights yet.")
        return FileResponse(
            path, filename=f"servus-{run_id[:8]}-{path.name}", media_type="application/octet-stream"
        )

    @router.post("/runs/{run_id}/open-folder")
    def open_folder(run_id: str):
        folder = Path(training.get(run_id)["folder"])
        if not folder.is_dir():
            raise UserError("This training folder has moved.")
        open_directory(folder)
        return {"message": "Training folder opened"}

    return router
