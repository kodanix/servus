"""Local HTTP security boundary and consistent application error responses."""

import logging
import secrets
from urllib.parse import urlparse

from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware

from servus.core.config import UserError


def configure_http(app, services):
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost", "testserver"])

    @app.middleware("http")
    async def local_boundary(request: Request, call_next):
        if request.url.path.startswith("/api/"):
            expected = services.store.settings.session_token
            if expected and not secrets.compare_digest(
                request.headers.get("x-servus-desktop-token", ""), expected
            ):
                return JSONResponse(
                    {"detail": "Open this workspace in the Servus desktop app."}, status_code=403
                )
            if (
                services.jobs.maintenance
                and request.method not in {"GET", "HEAD"}
                and not request.url.path.endswith("/cancel")
            ):
                return JSONResponse(
                    {"detail": "Storage maintenance is running. Wait for it to finish."}, status_code=409
                )
            origin = request.headers.get("origin")
            if origin and urlparse(origin).netloc != request.headers.get("host"):
                return JSONResponse(
                    {"detail": "Only requests from the local app are allowed."}, status_code=403
                )
            if request.method not in {"GET", "HEAD"} and not any(
                request.headers.get(header) == "1" for header in ("x-servus-client", "x-simpler-client")
            ):
                return JSONResponse({"detail": "Open Servus to perform this action."}, status_code=403)
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
        )
        if request.url.path.startswith("/api/") and not request.url.path.startswith("/api/images/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(UserError)
    async def user_error(request, exc):
        return JSONResponse({"detail": str(exc)}, status_code=400)

    @app.exception_handler(RequestValidationError)
    async def invalid_request(request, exc):
        # Pydantic's default response contains raw input (including rejected API keys).
        # Keep input and exception context out of the browser and HTTP logs.
        if request.url.path.startswith("/api/providers"):
            detail = "Check the provider settings. A required value is missing or outside its allowed range."
        else:
            detail = "Check the submitted settings. A required value is missing or invalid."
        return JSONResponse({"detail": detail}, status_code=422)

    @app.exception_handler(OSError)
    async def file_error(request, exc):
        logging.getLogger(__name__).exception("Filesystem operation failed")
        return JSONResponse(
            {"detail": "Could not access the folder. Check its permissions and free disk space."},
            status_code=400,
        )
