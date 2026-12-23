import asyncio
import base64
import binascii
import threading

from fastapi import APIRouter, Request, Response
from pydantic import Field

from servus.core.config import Cancelled, UserError
from servus.modules.chat.schemas import Strict
from servus.modules.dictation.live import MAX_CHUNK_BYTES
from servus.modules.dictation.model import MAX_AUDIO_BYTES
from servus.modules.dictation.settings import SpeechSettings


class LiveStart(Strict):
    context: str = Field(default="", max_length=500)


def dictation_router(dictation):
    router = APIRouter(prefix="/api/dictation")

    @router.get("/status")
    def status():
        return dictation.status()

    @router.post("/setup", status_code=202)
    def setup(verify: bool = False, model: str | None = None):
        return dictation.setup(model, force=verify)

    @router.delete("/models/{model}")
    def remove(model: str):
        return dictation.remove(model)

    @router.post("/transcribe")
    async def transcribe(request: Request):
        encoded = request.headers.get("X-Servus-Dictation-Context", "")
        try:
            if len(encoded) > 4096:
                raise ValueError()
            context = base64.b64decode(encoded, validate=True).decode("utf-8")[-500:]
        except (ValueError, binascii.Error, UnicodeDecodeError) as exc:
            raise UserError("Invalid dictation context. Try recording again.") from exc
        data = bytearray()
        async for chunk in request.stream():
            data.extend(chunk)
            if len(data) > MAX_AUDIO_BYTES:
                raise UserError("Record up to 16 MiB and two minutes at a time.")
        cancel = threading.Event()

        async def watch_disconnect():
            while not cancel.is_set():
                if await request.is_disconnected():
                    cancel.set()
                    return
                await asyncio.sleep(0.2)

        watcher = asyncio.create_task(watch_disconnect())
        try:
            return await asyncio.to_thread(dictation.transcribe, bytes(data), cancel, context)
        except Cancelled:
            return Response(status_code=499)
        finally:
            cancel.set()
            watcher.cancel()
            await asyncio.gather(watcher, return_exceptions=True)

    @router.put("/preferences")
    def preferences(request: SpeechSettings):
        return dictation.configure(request)

    @router.post("/sessions")
    def start_session(request: LiveStart):
        return dictation.live.start(request.context)

    @router.delete("/sessions/{session_id}")
    def cancel_session(session_id: str):
        return dictation.live.cancel(session_id)

    @router.post("/sessions/{session_id}/chunks")
    async def live_chunk(session_id: str, request: Request, sequence: int, final: bool = False):
        data = bytearray()
        async for chunk in request.stream():
            data.extend(chunk)
            if len(data) > MAX_CHUNK_BYTES:
                dictation.live.cancel(session_id)
                raise UserError("Send live audio in chunks of at most six seconds.")

        async def disconnect():
            while True:
                if await request.is_disconnected():
                    dictation.live.cancel(session_id)
                    return
                await asyncio.sleep(0.2)

        watcher = asyncio.create_task(disconnect())
        try:
            return await asyncio.to_thread(
                dictation.live.append, session_id, bytes(data), sequence, final=final
            )
        except Cancelled:
            return Response(status_code=499)
        finally:
            watcher.cancel()
            await asyncio.gather(watcher, return_exceptions=True)

    return router
