"""Local committed-change stream. Carries identifiers, never chat bodies or secrets."""

import asyncio
import json

from fastapi import APIRouter, Request
from starlette.responses import StreamingResponse


def change_router(store):
    router = APIRouter(prefix="/api")

    @router.get("/changes")
    async def changes(request: Request):
        async def stream():
            version = store.changes.version
            yield "data: " + json.dumps({"version": version, "reset": True, "records": []}) + "\n\n"
            while not store.changes.closed and not await request.is_disconnected():
                event = await asyncio.to_thread(store.changes.wait, version)
                version = event["version"]
                yield (
                    "data: " + json.dumps(event) + "\n\n"
                    if event["records"] or event["reset"]
                    else ": keepalive\n\n"
                )

        return StreamingResponse(
            stream(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    return router
