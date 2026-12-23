from urllib.parse import unquote

from fastapi import APIRouter, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field

from servus.core.config import UserError
from servus.modules.files.service import MAX_BYTES


class Rename(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=160)


def files_router(files):
    router = APIRouter(prefix="/api/files")

    @router.get("")
    def listed(q: str = Query(default="", max_length=200), kind: str | None = Query(default=None)):
        return files.list(q, kind)

    @router.post("", status_code=201)
    async def upload(request: Request, chat_id: str | None = Query(default=None, max_length=100)):
        data = bytearray()
        async for chunk in request.stream():
            data.extend(chunk)
            if len(data) > MAX_BYTES:
                raise UserError("Choose a file smaller than 50 MB.")
        name = unquote(request.headers.get("x-file-name", "File.txt"))
        saved = await run_in_threadpool(files.save, name, bytes(data), origin="added", chat_id=chat_id)
        try:
            # Reading it now reports a damaged or protected file while the person is looking.
            await run_in_threadpool(files.preview, saved["id"])
        except UserError:
            await run_in_threadpool(files.delete, saved["id"])
            raise
        return saved

    @router.get("/{file_id}/preview")
    def preview(file_id: str):
        return files.preview(file_id)

    @router.get("/{file_id}/content")
    def content(file_id: str, download: bool = False):
        record, path = files.get(file_id)
        # Shown or played inside the app; everything else is only ever saved.
        inline = record["kind"] in {"image", "audio"}
        return FileResponse(
            path,
            media_type=None if inline else "application/octet-stream",
            filename=None if inline and not download else record["name"],
        )

    @router.post("/{file_id}/transcribe", status_code=202)
    def transcribe(file_id: str):
        return files.transcribe_later(file_id)

    @router.patch("/{file_id}")
    def rename(file_id: str, request: Rename):
        return files.rename(file_id, request.name)

    @router.post("/{file_id}/open")
    def open_file(file_id: str):
        return files.open(file_id)

    @router.post("/{file_id}/reveal")
    def reveal(file_id: str):
        return files.reveal(file_id)

    @router.delete("/{file_id}")
    def delete(file_id: str):
        return files.delete(file_id)

    return router
