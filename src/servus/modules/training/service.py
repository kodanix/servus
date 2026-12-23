import gc
import importlib.util
import logging
import os
from functools import lru_cache
from importlib.metadata import PackageNotFoundError, version
from pathlib import Path

from servus.core.config import Cancelled, UserError
from servus.core.identity import now, uid
from servus.infrastructure.desktop.hardware import device_info
from servus.modules.models.labels import annotate
from servus.modules.training.datasets import Datasets
from servus.runtime.engines.training import LoraRunner

logger = logging.getLogger(__name__)


NEEDS_GPU = "Training needs a computer with an NVIDIA graphics card."


def capabilities():
    result = {"families": ["sd", "sdxl"]}
    installed = importlib.util.find_spec("torch") is not None
    if not all(importlib.util.find_spec(module) for module in ("diffusers", "peft", "numpy")) or (
        not installed and os.environ.get("SERVUS_MANAGED_RUNTIME") != "1"
    ):
        return {
            **result,
            "ready": False,
            "reason": "The training libraries are missing. Use the desktop app, which has them.",
        }
    if installed:
        return {**result, **installed_device()}
    # The desktop app downloads PyTorch when the first training starts, so look at the hardware only.
    name, memory = device_info()
    return {
        **result,
        "ready": memory is not None,
        "reason": None if memory is not None else NEEDS_GPU,
        "device": name,
        "vram_gb": memory,
    }


@lru_cache(maxsize=1)
def installed_device():
    import torch

    gpu = torch.cuda.is_available()
    return {
        "ready": gpu,
        "reason": None if gpu else NEEDS_GPU,
        "device": torch.cuda.get_device_name(0) if gpu else "CPU",
        "vram_gb": round(torch.cuda.get_device_properties(0).total_memory / 1024**3, 1) if gpu else None,
    }


class Training:
    def __init__(self, store, jobs, engine, runner_factory=LoraRunner):
        self.store, self.jobs, self.engine = store, jobs, engine
        self.datasets = Datasets(store)
        self.runner_factory = runner_factory

    def update(self, run_id, **changes):
        with self.store.lock:
            record = self.store.get("training", run_id)
            record.update(changes, updated_at=now())
            if "loss" in changes:
                point = {"step": changes["step"], "loss": changes["loss"]}
                record["history"] = [*record.get("history", []), point][-200:]
                with (Path(record["folder"]) / "metrics.jsonl").open("a", encoding="utf-8") as log:
                    import json

                    log.write(json.dumps({**point, "elapsed_seconds": changes["elapsed_seconds"]}) + "\n")
            return self.store.persist("training", record, Path(record["folder"]) / "run.json")

    def get(self, run_id):
        with self.jobs.lock, self.store.lock:
            record = self.store.get("training", run_id)
            if record["status"] in {"queued", "running"}:
                job = self.jobs.outcome(record.get("job_id"))
                if job["status"] in {"failed", "cancelled"}:
                    record = self.update(
                        run_id, status=job["status"], message=job["message"], finished_at=now()
                    )
            return record

    def list(self, project_id=None):
        records = [
            self.get(record["id"])
            for record in self.store.list("training")
            if not project_id or record["project_id"] == project_id
        ]
        return sorted(records, key=lambda item: item["created_at"], reverse=True)

    def start(self, request):
        with self.jobs.lock:
            project = self.store.get("project", request.project_id)
            model = self.store.get("model", request.model_id)
            dataset = self.store.get("dataset", request.dataset_id)
            if project.get("archived"):
                raise UserError("Restore this project before training.")
            if model["kind"] != "model" or model["family"] not in {"sd", "sdxl"}:
                raise UserError("Choose an SD 1.x or SDXL base model. FLUX training is not supported yet.")
            if dataset["project_id"] != project["id"]:
                raise UserError("Choose a dataset belonging to this project.")
            if not dataset["items"] or any(not item["caption"].strip() for item in dataset["items"]):
                raise UserError("Add a caption for every training image before starting.")
            for item in dataset["items"]:
                self.datasets.image_path(dataset["id"], item["id"])
            if not Path(model["path"]).exists():
                raise UserError("The base model has moved. Import it again first.")
            if not capabilities()["ready"]:
                raise UserError(capabilities()["reason"])
            run_id = uid()
            folder = Path(project["folder"]) / "training" / "runs" / run_id
            folder.mkdir(parents=True)
            record = {
                "id": run_id,
                "project_id": project["id"],
                "model_id": model["id"],
                "model_name": model["name"],
                "dataset_id": dataset["id"],
                "dataset_name": dataset["name"],
                "image_count": len(dataset["items"]),
                "name": request.name,
                "folder": str(folder),
                "config": request.model_dump(),
                "status": "queued",
                "phase": "queued",
                "step": 0,
                "loss": None,
                "history": [],
                "created_at": now(),
                "message": "Waiting for the local worker",
                "schema_version": 1,
            }
            self.store.persist_documents(
                "training",
                record,
                [
                    (folder / "run.json", record),
                    (folder / "dataset.json", dataset),
                    (folder / "base-model.json", model),
                ],
            )
            try:
                job = self.jobs.submit(
                    "train",
                    f"Training {request.name}",
                    lambda context: self.execute(run_id, model, dataset, context),
                    project["id"],
                    payload={"request": request.model_dump(), "dataset": dataset},
                )
            except UserError as exc:
                self.update(run_id, status="failed", message=str(exc), finished_at=now())
                raise
            return self.update(run_id, job_id=job["id"])

    def execute(self, run_id, model, dataset, context):
        record = self.update(run_id, status="running", job_id=context.record["id"], started_at=now())
        self.engine.unload()
        try:
            versions = {}
            for package in ("torch", "diffusers", "peft"):
                try:
                    versions[package] = version(package)
                except PackageNotFoundError:
                    pass
            self.update(run_id, versions=versions)
            path = self.runner_factory().fit(
                model,
                dataset,
                record["config"],
                Path(record["folder"]),
                context,
                lambda **changes: self.update(run_id, **changes),
            )
            trained = annotate(
                {
                    "id": uid(),
                    "name": record["name"],
                    "path": str(path),
                    "kind": "lora",
                    "family": model["family"],
                    "family_source": "detected",
                    "format": "single",
                    "license": model["license"],
                    "repo": None,
                    "revision": None,
                    "source": "training",
                    "base_model_id": model["id"],
                    "base_model_name": model["name"],
                    "training_run_id": run_id,
                    "created_at": now(),
                }
            )
            self.store.put("model", trained)
            self.update(
                run_id,
                status="completed",
                phase="completed",
                trained_model_id=trained["id"],
                finished_at=now(),
                message="LoRA saved to your model library",
            )
            return {"training_id": run_id, "model_id": trained["id"]}
        except Cancelled:
            self.update(
                run_id,
                status="cancelled",
                finished_at=now(),
                message="Stopped. Saved weight snapshots are kept in the run folder.",
            )
            raise
        except Exception as exc:
            logger.exception("Training run %s failed", run_id)
            message = (
                str(exc)
                if isinstance(exc, UserError)
                else (
                    "The GPU ran out of memory. Close other GPU apps and try 512 px with rank 4."
                    if "out of memory" in str(exc).lower()
                    else "Training could not finish. Check the dataset and model; details are in data/servus.log."
                )
            )
            self.update(run_id, status="failed", finished_at=now(), message=message)
            raise UserError(message) from exc
        finally:
            gc.collect()
            if importlib.util.find_spec("torch"):
                import torch

                if torch.cuda.is_available():
                    torch.cuda.empty_cache()
