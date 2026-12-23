"""Pick a service, paste a key: everything else is filled in."""

from types import SimpleNamespace

import httpx
import pytest

from servus.core.config import UserError
from servus.infrastructure.persistence.store import Store
from servus.infrastructure.secrets.vault import CredentialVault
from servus.modules.providers.schemas import ConnectService
from servus.modules.providers.service import Providers
from servus.modules.providers.services import SERVICES, suggested_models


@pytest.fixture(autouse=True)
def public_addresses(monkeypatch):
    monkeypatch.setattr("socket.getaddrinfo", lambda *a, **k: [(2, 1, 6, "", ("93.184.216.34", 443))])


@pytest.fixture
def store(settings):
    settings.prepare()
    store = Store(settings)
    yield store
    store.close()


def providers(store, handler):
    vault = CredentialVault("fixture", backend=None)
    vault.backend = None
    return Providers(store, SimpleNamespace(), vault=vault, transport=httpx.MockTransport(handler))


def test_a_key_is_all_it_takes(store):
    seen = []

    def handle(request):
        seen.append(request)
        return httpx.Response(
            200,
            json={
                "data": [
                    {
                        "id": "claude-new",
                        "display_name": "Claude New",
                        "created_at": "2026-05-01T00:00:00Z",
                        "max_input_tokens": 1000000,
                        "max_tokens": 64000,
                    },
                    {"id": "claude-old", "created_at": "2024-05-01T00:00:00Z"},
                ]
            },
        )

    service = providers(store, handle)
    connection = service.connect(ConnectService(service="anthropic", api_key=" secret-key "))
    assert connection["status"] == "connected" and connection["name"] == "Anthropic"
    assert [model["id"] for model in connection["models"]] == ["claude-new", "claude-old"]
    first = service.models()[0]
    assert first["name"] == "Claude New" and first["tools_supported"]
    assert (first["context_window"], first["max_output_tokens"]) == (1000000, 64000)
    assert seen[0].headers["authorization"] == "Bearer secret-key"
    assert str(seen[0].url) == "https://api.anthropic.com/v1/models?limit=1000"
    assert "secret-key" not in str(service.store.list("provider_connection"))


def test_a_refused_key_leaves_nothing_behind(store):
    service = providers(store, lambda request: httpx.Response(401))
    with pytest.raises(UserError, match="not accepted"):
        service.connect(ConnectService(service="openai", api_key="wrong"))
    assert not service.list()


def test_connecting_again_changes_the_key_and_keeps_chosen_models(store):
    service = providers(store, lambda r: httpx.Response(200, json={"data": [{"id": "one"}, {"id": "two"}]}))
    first = service.connect(ConnectService(service="groq", api_key="a"))
    record = service._record(first["id"])
    record["models"] = record["models"][:1]
    service.store.put("provider_connection", record)
    again = service.connect(ConnectService(service="groq", api_key="b"))
    assert again["id"] == first["id"] and len(again["models"]) == 1
    assert len(service.list()) == 1


def test_local_programs_need_no_key(store):
    service = providers(store, lambda r: httpx.Response(200, json={"data": [{"id": "llama"}]}))
    assert service.connect(ConnectService(service="ollama"))["models"][0]["id"] == "llama"
    with pytest.raises(UserError, match="Paste your API key"):
        service.connect(ConnectService(service="openai"))

    def closed(request):
        raise httpx.ConnectError("refused")

    with pytest.raises(UserError, match="Ollama was not found on this computer"):
        providers(store, closed).connect(ConnectService(service="ollama"))


def test_only_chat_models_are_suggested():
    rows = [
        {"id": "gpt-9", "created": 5},
        {"id": "gpt-9-2026-01-01", "created": 6},
        {"id": "text-embedding-3", "created": 9},
        {"id": "gpt-image-2", "created": 9},
        {"id": "painter", "architecture": {"output_modalities": ["image"]}, "created": 9},
        {"id": "no-tools", "supported_parameters": ["stop"], "created": 9},
        {
            "id": "maker/priced",
            "created": 7,
            "supported_parameters": ["tools"],
            "context_length": 200000,
            "top_provider": {"max_completion_tokens": 32000},
            "pricing": {"prompt": "0.0000025", "completion": "-1"},
        },
    ]
    models = suggested_models(rows)
    assert [model.id for model in models] == ["maker/priced", "gpt-9", "no-tools"]
    assert models[0].input_per_million == 2.5 and models[0].output_per_million is None
    assert not models[2].tools


def test_every_service_has_a_usable_address():
    assert len({item["id"] for item in SERVICES}) == len(SERVICES)
    for item in SERVICES:
        assert item["endpoint"].startswith("https://" if item["key_page"] else "http://127.0.0.1:")
