import argparse
import logging
import os
import threading
import time
import urllib.error
import urllib.request
import webbrowser
from logging.handlers import RotatingFileHandler

import uvicorn

from servus import __version__
from servus.app.factory import create_app
from servus.core.config import Settings
from servus.infrastructure.desktop.owner import close_with_owner
from servus.infrastructure.desktop.upgrades import prepare_upgrade
from servus.infrastructure.web.trust import use_computer_certificates


def main():
    parser = argparse.ArgumentParser(description="Servus — a local image workspace")
    parser.add_argument("--port", type=int, default=7865)
    parser.add_argument("--open", action="store_true", help="Open the workspace in your browser")
    args = parser.parse_args()
    settings = Settings()
    settings.prepare()
    prepare_upgrade(settings, __version__)
    use_computer_certificates(settings.data_dir)
    handler = RotatingFileHandler(
        settings.data_dir / "servus.log", maxBytes=2_000_000, backupCount=2, encoding="utf-8"
    )
    logging.basicConfig(
        level=logging.INFO,
        handlers=[handler, logging.StreamHandler()],
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    # Model credentials are never logged. Suppress verbose HTTP request tracing.
    logging.getLogger("httpx").setLevel(logging.WARNING)
    url = f"http://127.0.0.1:{args.port}"
    if args.open:

        def open_when_ready():
            for _ in range(60):
                try:
                    with urllib.request.urlopen(url + "/api/system", timeout=1):
                        webbrowser.open(url)
                        return
                except (OSError, urllib.error.URLError):
                    time.sleep(0.5)

        threading.Thread(target=open_when_ready, daemon=True).start()
    app = create_app(settings)
    server = uvicorn.Server(
        uvicorn.Config(app, host="127.0.0.1", port=args.port, log_level="info", timeout_graceful_shutdown=5)
    )

    def shutdown():
        app.state.store.changes.close()
        server.should_exit = True

    app.state.request_shutdown = shutdown
    owner = os.environ.get("SERVUS_DESKTOP_PID", "")
    if owner.isdigit():
        close_with_owner(int(owner), shutdown)
    server.run()


if __name__ == "__main__":
    main()
