import shutil

from fastapi import APIRouter, Request
from huggingface_hub import get_token

from servus import __version__
from servus.core.config import UserError
from servus.core.resource_policy import ResourcePreference, ResourceStatus
from servus.core.schemas import FolderRequest, Message, PathResult, SystemInfo
from servus.infrastructure.desktop import paths as desktop_paths
from servus.infrastructure.desktop.hardware import device_info
from servus.infrastructure.persistence.resource_settings import ResourceSettings
from servus.runtime.engines.image import runtime_ready


def system_router(store):
    router = APIRouter(prefix="/api")
    device, memory = device_info()
    resources = ResourceSettings(store)

    @router.get("/system/resources", response_model=ResourceStatus)
    def resource_settings():
        return resources.status()

    @router.put("/system/resources", response_model=ResourceStatus)
    def resource_preferences(request: ResourcePreference):
        return resources.update(request)

    @router.get("/system", response_model=SystemInfo)
    def system():
        return {
            "version": __version__,
            "device": device,
            "vram_gb": memory,
            "runtime_ready": runtime_ready(),
            "projects_dir": str(store.settings.projects_dir),
            "data_dir": str(store.settings.data_dir),
            "free_gb": round(shutil.disk_usage(store.settings.data_dir).free / 1024**3, 1),
            "token_available": bool(get_token()),
        }

    @router.post("/system/shutdown", response_model=Message, status_code=202)
    def shutdown(request: Request):
        callback = getattr(request.app.state, "request_shutdown", None)
        if callback is None:
            raise UserError("Stop this development instance from its terminal.")
        callback()
        return {"message": "Stopping after the current model operation. Completed images are saved."}

    @router.post("/system/pick-path", response_model=PathResult)
    def pick_path(request: FolderRequest):
        return desktop_paths.pick_path(request.mode)

    return router
