from urllib.parse import unquote

from fastapi import APIRouter, Request
from fastapi.responses import FileResponse
from starlette.concurrency import run_in_threadpool

from servus.core.config import UserError
from servus.modules.web_access.schemas import Download


def web_router(web):
    router = APIRouter(prefix="/api")

    @router.get("/web/chats/{chat_id}")
    def status(chat_id: str):
        return web.status(chat_id)

    @router.post("/web/chats/{chat_id}/close")
    def close(chat_id: str):
        web.store.get("chat", chat_id)
        return web.browser.call("chat:" + chat_id, "close")

    @router.get("/web/projects/{project_id}/files")
    def files(project_id: str):
        web.store.get("project", project_id)
        return web.files.list(project_id)

    @router.post("/web/downloads", status_code=202)
    def download(request: Download):
        if not request.project_id:
            raise UserError("Choose a project for this download.")
        return web.files.start(request.url, request.project_id, request.filename, request.max_bytes)

    @router.get("/web/files/{file_id}/content")
    def content(file_id: str):
        record, path = web.files.get_path(file_id)
        return FileResponse(path, media_type="application/octet-stream", filename=record["name"])

    @router.post("/text/chats/{chat_id}/attachments", status_code=201)
    async def attach(chat_id: str, request: Request):
        web.store.get("chat", chat_id)
        data = bytearray()
        async for chunk in request.stream():
            data.extend(chunk)
            if len(data) > 10 * 1024**2:
                raise UserError("Choose an image smaller than 10 MB.")
        name = unquote(request.headers.get("x-file-name", "Screenshot.png"))
        return await run_in_threadpool(web.attachments.save, chat_id, name, bytes(data))

    @router.get("/text/attachments/{attachment_id}/content")
    def image(attachment_id: str):
        _, path = web.attachments.get(attachment_id)
        return FileResponse(path, media_type="image/png")

    return router
