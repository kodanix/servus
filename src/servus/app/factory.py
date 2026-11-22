"""Application entry point; concrete dependency wiring lives in dependencies.py."""

from dataclasses import fields

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from servus import __version__
from servus.app.dependencies import build_services
from servus.app.http import configure_http
from servus.app.lifespan import application_lifespan
from servus.app.routes import register_routes
from servus.core.config import Settings
from servus.runtime.engines.image import ImageEngine


def create_app(settings: Settings | None = None, engine_factory=ImageEngine):
    services = build_services(settings or Settings(), engine_factory)
    app = FastAPI(
        title="Servus",
        version=__version__,
        lifespan=application_lifespan(services),
        docs_url=None,
        redoc_url=None,
    )
    app.state.services = services
    for field in fields(services):
        setattr(app.state, field.name, getattr(services, field.name))
    configure_http(app, services)
    register_routes(app, services)
    app.mount("/mcp", services.mcp_app, name="mcp")
    if services.store.settings.web_dir.is_dir():
        app.mount("/", StaticFiles(directory=services.store.settings.web_dir, html=True), name="web")
    return app
