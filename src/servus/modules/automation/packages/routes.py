import base64
import binascii

from fastapi import APIRouter, Response

from servus.core.config import UserError
from servus.modules.automation.packages.schemas import ExportOptions, ImportOptions, Upload


def package_router(packages):
    router = APIRouter(prefix="/api/automation-packages")

    @router.get("")
    def pending():
        return packages.list()

    @router.post("/preview")
    def preview(request: Upload):
        try:
            content = base64.b64decode(request.content, validate=True)
        except (ValueError, binascii.Error) as exc:
            raise UserError("The automation upload is invalid.") from exc
        return packages.preview_bytes(content, request.filename)

    @router.post("/export")
    def export(request: ExportOptions):
        content = packages.export(request.workflow, bundle=request.bundle, workflow_id=request.workflow_id)
        suffix = "servusflow" if request.bundle else "servusflow.json"
        return Response(
            content,
            media_type="application/zip" if request.bundle else "application/json",
            headers={"Content-Disposition": f'attachment; filename="workflow.{suffix}"'},
        )

    @router.get("/{package_id}")
    def status(package_id: str):
        return packages.preview(package_id)

    @router.get("/{package_id}/source")
    def source(package_id: str):
        return Response(
            packages.source(package_id),
            media_type="application/zip",
            headers={"Content-Disposition": 'attachment; filename="source.servusflow"'},
        )

    @router.post("/{package_id}/prepare", status_code=202)
    def prepare(package_id: str, request: ImportOptions):
        return packages.prepare(package_id, request)

    @router.post("/{package_id}/cancel")
    def cancel(package_id: str):
        record = packages.store.get("workflow_package", package_id)
        if record.get("job_id"):
            packages.jobs.cancel(record["job_id"])
        return packages.preview(package_id)

    return router
