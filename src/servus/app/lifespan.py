"""Application lifecycle: release worker and queues before closing persistence."""

import logging
from contextlib import asynccontextmanager


def application_lifespan(services):
    @asynccontextmanager
    async def lifespan(app):
        try:
            services.tasks.start_scheduler()
            async with services.mcp_server.session_manager.run():
                yield
        finally:
            # Stop accepting new jobs before shutting down their concrete adapters.
            services.jobs.closing = True
            services.tasks.close()
            sandboxes = getattr(services, "sandboxes", None)
            if sandboxes:
                try:
                    sandboxes.close()
                except Exception:
                    logging.getLogger(__name__).exception("Workspace shutdown cleanup failed")
            for close in (
                services.dictation.close,
                services.speaking.close,
                services.web_access.close,
                services.runtime.close,
                services.jobs.close,
                services.insights.close,
                services.engine.unload,
                services.text_engine.unload,
            ):
                try:
                    close()
                except Exception:
                    logging.getLogger(__name__).exception("Application shutdown cleanup failed")
            services.jobs.when_drained(services.store.close)
            services.jobs.when_drained(services.providers.close)
            services.jobs.when_drained(services.connections.close)

    return lifespan
