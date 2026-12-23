import asyncio
import threading

from fastapi import APIRouter, Request, Response
from pydantic import Field

from servus.core.config import Cancelled
from servus.modules.chat.schemas import Strict
from servus.modules.speaking.service import MAX_CHARACTERS, SpeakingSettings


class Say(Strict):
    text: str = Field(min_length=1, max_length=MAX_CHARACTERS)
    language: str = Field(default="en", max_length=5, description="The language of the app, used as a hint")
    part: int = Field(default=0, ge=0, le=5000)
    voice: str | None = Field(default=None, pattern="^[FM][1-5]$")
    speed: float | None = Field(default=None, ge=0.7, le=1.6)


class SaveSpeech(Strict):
    text: str = Field(min_length=1, max_length=MAX_CHARACTERS)
    name: str = Field(default="", max_length=160)
    language: str = Field(default="en", max_length=5)
    voice: str | None = Field(default=None, pattern="^[FM][1-5]$")
    speed: float | None = Field(default=None, ge=0.7, le=1.6)


def speaking_router(speaking):
    router = APIRouter(prefix="/api/speaking")

    @router.get("/status")
    def status():
        return speaking.status()

    @router.post("/setup", status_code=202)
    def setup(verify: bool = False):
        return speaking.setup(force=verify)

    @router.delete("/model")
    def remove():
        return speaking.remove()

    @router.put("/preferences")
    def preferences(request: SpeakingSettings):
        return speaking.configure(request)

    @router.post("/say", response_class=Response)
    async def say(body: Say, request: Request):
        cancel = threading.Event()

        async def watch_disconnect():
            while not cancel.is_set():
                if await request.is_disconnected():
                    cancel.set()
                    return
                await asyncio.sleep(0.2)

        watcher = asyncio.create_task(watch_disconnect())
        try:
            sound, parts = await asyncio.to_thread(
                speaking.say,
                body.text,
                hint=body.language,
                part=body.part,
                voice=body.voice,
                speed=body.speed,
                cancel=cancel,
            )
            return Response(sound, media_type="audio/wav", headers={"X-Servus-Parts": str(parts)})
        except Cancelled:
            return Response(status_code=499)
        finally:
            cancel.set()
            watcher.cancel()
            await asyncio.gather(watcher, return_exceptions=True)

    @router.post("/files", status_code=202)
    def save(body: SaveSpeech):
        return speaking.save_later(body)

    return router
