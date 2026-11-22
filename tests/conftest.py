import pytest
from fastapi.testclient import TestClient

from servus.app.factory import create_app
from servus.core.config import Settings


class NoEngine:
    def __init__(self, store):
        self.store = store

    def unload(self):
        pass


@pytest.fixture
def settings(tmp_path):
    return Settings(data_dir=tmp_path / "data", projects_dir=tmp_path / "projects", web_dir=tmp_path / "web")


@pytest.fixture
def app(settings):
    application = create_app(settings, engine_factory=NoEngine)
    # Metadata-only fixtures cannot prepare real weights after a mocked reply.
    # Residency tests supply their own engine; native checks use create_app directly.
    application.state.chats.engine.preload = lambda *args: {"fixture": True}
    return application


@pytest.fixture
def client(app):
    with TestClient(app, headers={"x-servus-client": "1"}) as client:
        yield client
