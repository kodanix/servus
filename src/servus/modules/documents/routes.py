"""Bounded upload and explicit project-scoped document HTTP adapters."""

import csv
import io
from urllib.parse import quote

from fastapi import APIRouter, Query, Request
from fastapi.responses import FileResponse, Response

from servus.core.config import UserError
from servus.modules.documents.exports import export_text
from servus.modules.documents.extraction import MAX_BYTES


def document_router(documents):
    router = APIRouter(prefix="/api")

    @router.get("/projects/{project_id}/documents")
    def listing(project_id: str):
        return documents.list(project_id)

    @router.post("/projects/{project_id}/documents", status_code=202)
    async def upload(project_id: str, request: Request, filename: str = Query(min_length=1, max_length=180)):
        content = bytearray()
        async for chunk in request.stream():
            if len(content) + len(chunk) > MAX_BYTES:
                raise UserError("Choose a nonempty document smaller than 20 MiB.")
            content.extend(chunk)
        return documents.import_bytes(project_id, filename, bytes(content))

    @router.get("/documents/search")
    def search(
        project_id: str,
        q: str = Query(default="", max_length=1000),
        limit: int = Query(default=12, ge=1, le=30),
    ):
        result = documents.retrieve(project_id, q, max_chars=32_000)
        return {**result, "excerpts": result["excerpts"][:limit]}

    @router.get("/documents/{identity}")
    def preview(identity: str):
        return documents.read(identity)

    @router.post("/documents/{identity}/reindex", status_code=202)
    def reindex(identity: str):
        return documents.reindex(identity)

    @router.get("/documents/{identity}/source")
    def source(identity: str, sha256: str | None = Query(default=None, pattern="^[a-f0-9]{64}$")):
        record, path = documents.source(identity, sha256)
        return FileResponse(
            path,
            filename=record["name"],
            media_type="application/octet-stream",
            headers={"X-Content-Type-Options": "nosniff"},
        )

    @router.get("/documents/{identity}/export")
    def export(identity: str, format: str = Query(default="txt")):
        record = documents.read(identity)
        text = "\n\n".join(
            f"{chunk['citation']} {chunk['locator']}\n{chunk['text']}" for chunk in record["chunks"]
        )
        if format == "csv":
            output = io.StringIO(newline="")
            writer = csv.writer(output)
            writer.writerow(["citation", "source", "location", "text"])
            writer.writerows(
                [chunk["citation"], record["name"], chunk["locator"], chunk["text"]]
                for chunk in record["chunks"]
            )
            text = output.getvalue()
        body, media, name = export_text(record["name"], text, format)
        return Response(
            body,
            media_type=media,
            headers={
                "Content-Disposition": "attachment; filename*=UTF-8''" + quote(name),
                "X-Content-Type-Options": "nosniff",
            },
        )

    return router
