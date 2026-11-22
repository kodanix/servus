from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict

from servus.core.config import UserError
from servus.modules.onboarding.service import ACTIVE


class SetupRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    small: bool = False


def onboarding_router(service):
    router = APIRouter(prefix="/api")

    @router.get("/onboarding")
    def state():
        return service.state()

    @router.post("/onboarding/start", status_code=202)
    def start(request: SetupRequest):
        return service.start(request.small)

    @router.post("/onboarding/complete")
    def complete():
        return service.complete()

    @router.get("/desktop/state")
    def desktop_state():
        return {
            "desktop": service.store.settings.desktop,
            "active_jobs": sum(j["status"] in ACTIVE for j in service.store.list("job")),
            "maintenance": service.jobs.maintenance,
        }

    @router.post("/desktop/prepare-update")
    def prepare_update(request: Request):
        if not service.store.settings.desktop:
            raise UserError("Use the desktop app to install updates.")
        callback = getattr(request.app.state, "request_shutdown", None)
        if not callback:
            raise UserError("This instance cannot restart itself.")
        with service.jobs.lock:
            if service.jobs.maintenance or any(j["status"] in ACTIVE for j in service.store.list("job")):
                raise UserError(
                    "Finish or stop active tasks before restarting. Your update is ready and saved."
                )
            service.store.flush_files()
            service.jobs.maintenance = True
            service.jobs.closing = True
            try:
                callback()
            except BaseException:
                service.jobs.maintenance = False
                service.jobs.closing = False
                raise
        return {"ready": True}

    return router
