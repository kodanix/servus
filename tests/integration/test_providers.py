import json
import time
from types import SimpleNamespace

import httpx
import pytest

from servus.core.config import Cancelled, OutcomeUnknown, UserError
from servus.infrastructure.persistence.store import Store
from servus.infrastructure.providers.http import ProviderHTTP
from servus.infrastructure.secrets.vault import CredentialVault
from servus.modules.providers.schemas import Connection, CreateConnection, ProviderModel, ReplaceKey
from servus.modules.providers.service import Providers
from servus.runtime.jobs import Jobs
from servus.runtime.model_router import ModelRouter


class Context:
    def __init__(self):
        self.record = {"id": "test-job"}
        self.cancelled = False

    def check(self):
        if self.cancelled:
            raise Cancelled()

    def update(self, *_, **__):
        pass


@pytest.fixture
def provider_store(settings):
    settings.prepare()
    store = Store(settings)
    yield store
    store.close()


def setup_provider(store, handler, *, models=None, **changes):
    service = Providers(
        store,
        SimpleNamespace(),
        vault=CredentialVault("fixture", backend=None),
        transport=httpx.MockTransport(handler),
    )
    record = service.create(
        CreateConnection(
            name="Test API",
            api_key="sentinel-provider-secret",
            storage="session",
            models=models or [ProviderModel(id="test-model", tools=True, context_window=32768)],
            **changes,
        )
    )
    model = service.models()[0]
    return service, record, model


def sse(*events):
    return "".join(
        "data: " + (event if isinstance(event, str) else json.dumps(event)) + "\n\n" for event in events
    )


def success_events(text="hello"):
    return sse(
        {"type": "response.output_text.delta", "delta": text},
        {
            "type": "response.completed",
            "response": {"usage": {"input_tokens": 5, "output_tokens": 2}, "output": []},
        },
    )


def snapshot(text="Hi"):
    return {"content": text, "system_prompt": "Help clearly.", "turns": [], "sources": []}


SETTINGS = {"max_tokens": 64, "context_window": 8192, "temperature": 0.7}


def test_keys_never_enter_catalogue_or_public_connection(provider_store):
    service, public, _ = setup_provider(provider_store, lambda r: httpx.Response(200, json={"data": []}))
    assert public["has_key"]
    assert "credential_ref" not in public and "credential_namespace" not in public
    assert "sentinel-provider-secret" not in json.dumps(provider_store.snapshot())
    assert "sentinel-provider-secret" not in json.dumps(service.list())
    assert service.verify(public["id"])["status"] == "connected"
    assert "sentinel-provider-secret" not in json.dumps(provider_store.snapshot())


def test_session_key_is_missing_after_restart(provider_store):
    service, public, model = setup_provider(provider_store, lambda r: httpx.Response(200))
    service.close()
    restarted = Providers(provider_store, SimpleNamespace())
    assert not restarted.get(public["id"])["has_key"]
    with pytest.raises(UserError, match="API key"):
        restarted.reply(model, snapshot(), SETTINGS, Context(), lambda *_: None)


def test_vault_failure_does_not_fallback_to_plaintext(provider_store):
    vault = CredentialVault("fixture")
    vault.backend = None
    service = Providers(
        provider_store,
        SimpleNamespace(),
        vault=vault,
        transport=httpx.MockTransport(lambda r: httpx.Response(200)),
    )
    with pytest.raises(UserError, match="session-only"):
        service.create(CreateConnection(name="No vault", api_key="secret", storage="system"))
    assert provider_store.list("provider_connection") == []


def test_failed_catalogue_commit_removes_new_key(provider_store, monkeypatch):
    vault = CredentialVault("fixture")
    service = Providers(
        provider_store,
        SimpleNamespace(),
        vault=vault,
        transport=httpx.MockTransport(lambda r: httpx.Response(200)),
    )
    monkeypatch.setattr(
        provider_store, "put", lambda *_: (_ for _ in ()).throw(RuntimeError("commit failed"))
    )
    with pytest.raises(RuntimeError):
        service.create(CreateConnection(name="Failure", api_key="secret", storage="session"))
    assert not vault.memory


def test_key_rotation_and_forget_preserve_connection(provider_store):
    service, public, _ = setup_provider(provider_store, lambda r: httpx.Response(200))
    old = provider_store.get("provider_connection", public["id"])["credential_ref"]
    service.replace_key(public["id"], ReplaceKey(api_key="replacement", storage="session"))
    assert old not in service.vault.memory
    service.remove_key(public["id"])
    assert not service.get(public["id"])["has_key"]
    assert not service.get(public["id"])["enabled"]


def test_connection_endpoint_cannot_rebind_existing_credential(provider_store):
    service, public, _ = setup_provider(provider_store, lambda r: httpx.Response(200))
    with pytest.raises(UserError, match="Create a new connection"):
        service.update(
            public["id"], Connection(name="Changed", kind="compatible", endpoint="https://example.com/v1")
        )


def test_native_stream_is_explicit_stateless_and_usage_is_saved(provider_store):
    requests = []

    def handle(request):
        requests.append(request)
        return httpx.Response(
            200,
            headers={"content-type": "text/event-stream", "x-request-id": "request-1"},
            text=success_events(),
        )

    service, _, model = setup_provider(provider_store, handle)
    updates = []
    result = service.reply(
        model, snapshot(), SETTINGS, Context(), lambda content, usage: updates.append(content)
    )
    body = json.loads(requests[0].content)
    assert body["store"] is False and body["stream"] is True
    assert "temperature" not in body
    assert requests[0].url.path == "/v1/responses"
    assert result["content"] == "hello" and result["output_tokens"] == 2
    assert updates[0] == "hello"
    assert service.usage()[0]["status"] == "completed"
    assert service.usage()[0]["cost_usd"] is None


def test_shared_context_is_explicit_and_no_other_chats_read(provider_store):
    seen = []
    service, _, model = setup_provider(
        provider_store,
        lambda request: (
            seen.append(json.loads(request.content)) or httpx.Response(200, text=success_events())
        ),
    )
    source = {
        "id": "chosen",
        "title": "Chosen",
        "turns": [[{"role": "user", "content": "a"}, {"role": "assistant", "content": "b"}]],
    }
    data = {
        **snapshot(),
        "sources": [source],
        "turns": [[{"role": "user", "content": "old"}, {"role": "assistant", "content": "answer"}]],
    }
    result = service.reply(model, data, SETTINGS, Context(), lambda *_: None)
    assert "Chosen" in json.dumps(seen[0])
    assert seen[0]["input"][-3:] == [
        {"role": "user", "content": "old"},
        {"role": "assistant", "content": "answer"},
        {"role": "user", "content": "Hi"},
    ]
    assert result["context_sources"] == [{"id": "chosen", "title": "Chosen", "turns": 1}]


def test_native_tool_call_normalizes_to_existing_executor(provider_store):
    event = {
        "type": "response.completed",
        "response": {
            "output": [
                {
                    "type": "function_call",
                    "call_id": "c1",
                    "name": "list_models",
                    "arguments": '{"type":"text"}',
                }
            ],
            "usage": {"input_tokens": 5, "output_tokens": 4},
        },
    }
    service, _, model = setup_provider(provider_store, lambda request: httpx.Response(200, text=sse(event)))
    tools = [
        {
            "type": "function",
            "function": {
                "name": "list_models",
                "description": "List",
                "parameters": {"type": "object", "properties": {"type": {"type": "string"}}},
            },
        }
    ]
    reply = service.converse(
        model, [{"role": "user", "content": "List models"}], tools, Context(), lambda *_: None
    )
    assert reply["tool_calls"] == [{"id": "c1", "name": "list_models", "arguments": '{"type":"text"}'}]


def test_compatible_stream_uses_chat_completion_endpoint(provider_store):
    seen = []
    content = sse(
        {"choices": [{"delta": {"content": "Compatible"}}]},
        {"choices": [], "usage": {"prompt_tokens": 10, "completion_tokens": 3}},
        "[DONE]",
    )
    service, _, model = setup_provider(
        provider_store,
        lambda request: seen.append(request) or httpx.Response(200, text=content),
        kind="compatible",
        endpoint="http://127.0.0.1:1234/v1",
        local_endpoint=True,
    )
    result = service.reply(model, snapshot(), SETTINGS, Context(), lambda *_: None)
    assert seen[0].url.path == "/v1/chat/completions"
    assert result["content"] == "Compatible" and result["input_tokens"] == 10


@pytest.mark.parametrize(
    "response",
    [
        httpx.Response(200, text=sse({"type": "response.output_text.delta", "delta": "partial"})),
        httpx.Response(500),
        httpx.Response(200, text="data: not json\n\n"),
    ],
)
def test_uncertain_paid_outcome_is_not_retried(provider_store, response):
    count = []
    service, _, model = setup_provider(provider_store, lambda request: count.append(1) or response)
    with pytest.raises(OutcomeUnknown):
        service.reply(model, snapshot(), SETTINGS, Context(), lambda *_: None)
    assert len(count) == 1
    assert service.usage()[0]["status"] == "outcome_unknown"


def test_rejection_is_sanitized_and_redirect_never_followed(provider_store):
    requests = []
    service, _, model = setup_provider(
        provider_store,
        lambda request: (
            requests.append(request)
            or httpx.Response(
                302, headers={"location": "https://attacker.example/steal"}, text="sentinel-provider-secret"
            )
        ),
    )
    with pytest.raises(UserError, match="redirected") as error:
        service.reply(model, snapshot(), SETTINGS, Context(), lambda *_: None)
    assert "sentinel" not in str(error.value)
    assert len(requests) == 1


def test_stop_preserves_uncertain_usage(provider_store):
    calls = []
    service, _, model = setup_provider(
        provider_store, lambda request: calls.append(request) or httpx.Response(200, text=success_events())
    )
    context = Context()

    def stop(*_):
        context.cancelled = True

    with pytest.raises(OutcomeUnknown, match="may still charge"):
        service.reply(model, snapshot(), SETTINGS, context, stop)
    assert service.usage()[0]["status"] == "outcome_unknown"
    assert len(calls) == 1


def test_cancelled_dispatched_provider_job_cannot_be_retried(provider_store):
    calls = []
    service, _, model = setup_provider(
        provider_store, lambda request: calls.append(request) or httpx.Response(200, text=success_events())
    )
    jobs = Jobs(provider_store)
    try:

        def work(context):
            return service.reply(
                model, snapshot(), SETTINGS, context, lambda *_: jobs.cancel(context.record["id"])
            )

        job = jobs.submit("text", "Provider cancellation", work, lane="provider")
        jobs.retry_handlers["text"] = lambda *_: pytest.fail("Unknown paid request cannot be retried")
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            outcome = jobs.outcome(job["id"])
            if outcome["status"] not in {"queued", "running"}:
                break
            time.sleep(0.01)
        assert outcome["status"] == "outcome_unknown"
        with pytest.raises(UserError):
            jobs.retry(job["id"])
        assert service.usage()[0]["status"] == "outcome_unknown" and len(calls) == 1
    finally:
        jobs.close()


def test_cancellation_before_dispatch_never_reserves_or_sends(provider_store):
    service, _, model = setup_provider(
        provider_store, lambda request: pytest.fail("Cancelled request must not dispatch")
    )
    context = Context()
    context.cancelled = True
    with pytest.raises(Cancelled):
        service.reply(model, snapshot(), SETTINGS, context, lambda *_: None)
    assert service.usage() == []


def test_budget_reserves_before_dispatch_and_unpriced_is_not_free(provider_store):
    called = []
    service, _, model = setup_provider(
        provider_store, lambda request: called.append(1) or httpx.Response(200), monthly_budget_usd=0.001
    )
    with pytest.raises(UserError, match="token prices"):
        service.reply(model, snapshot(), SETTINGS, Context(), lambda *_: None)
    assert not called


def test_unknown_reservation_survives_restart(provider_store):
    provider_store.put(
        "provider_usage",
        {
            "id": "reserved",
            "status": "reserved",
            "reserved_usd": 3,
            "created_at": "2026-11-01",
            "connection_id": "fixture",
        },
    )
    Providers(provider_store, SimpleNamespace())
    row = provider_store.get("provider_usage", "reserved")
    assert row["status"] == "outcome_unknown" and row["reserved_usd"] == 3


def test_disabled_connection_cannot_start_queued_work(provider_store):
    called = []
    service, public, model = setup_provider(
        provider_store, lambda request: called.append(1) or httpx.Response(200)
    )
    service.enabled(public["id"], False)
    with pytest.raises(UserError, match="disabled"):
        service.reply(model, snapshot(), SETTINGS, Context(), lambda *_: None)
    assert not called


def test_router_never_falls_back_to_local_engine(provider_store):
    service, _, model = setup_provider(provider_store, lambda r: httpx.Response(401))
    local = SimpleNamespace(reply=lambda *_: pytest.fail("No paid-to-local fallback"))
    router = ModelRouter(provider_store, local, service)
    assert router.lane(router.resolve(model["id"])) == "provider"
    with pytest.raises(UserError, match="key was not accepted"):
        router.reply(model, snapshot(), SETTINGS, Context(), lambda *_: None)


def test_remote_address_is_pinned_with_original_tls_identity(monkeypatch):
    adapter = ProviderHTTP()
    monkeypatch.setattr(
        "socket.getaddrinfo", lambda *a, **k: [(None, None, None, None, ("93.184.216.34", 443))]
    )
    url, headers, extensions = adapter.request_target(
        {"kind": "compatible", "endpoint": "https://models.example/v1", "local_endpoint": False}, "/models"
    )
    assert url.host == "93.184.216.34"
    assert headers["Host"] == "models.example"
    assert extensions["sni_hostname"] == "models.example"
    monkeypatch.setattr(
        "socket.getaddrinfo", lambda *a, **k: [(None, None, None, None, ("169.254.169.254", 443))]
    )
    with pytest.raises(UserError, match="non-public"):
        adapter.request_target(
            {"kind": "compatible", "endpoint": "https://models.example/v1", "local_endpoint": False},
            "/models",
        )


def test_local_connection_disallows_dns_and_lan(provider_store):
    service = Providers(provider_store, SimpleNamespace())
    for endpoint in ("http://localhost:1234/v1", "http://192.168.1.2/v1", "http://169.254.169.254/v1"):
        with pytest.raises(UserError):
            service.create(
                CreateConnection(
                    name="Unsafe",
                    api_key="secret",
                    storage="session",
                    kind="compatible",
                    endpoint=endpoint,
                    local_endpoint=True,
                )
            )


def test_oversized_unterminated_event_is_stopped(provider_store):
    service, _, model = setup_provider(
        provider_store, lambda r: httpx.Response(200, content=b"data: " + b"x" * (600 * 1024))
    )
    with pytest.raises(OutcomeUnknown, match="oversized"):
        service.reply(model, snapshot(), SETTINGS, Context(), lambda *_: None)
    assert service.usage()[0]["status"] == "outcome_unknown"


def test_native_tool_schemas_count_towards_admission(provider_store):
    called = []
    service, _, model = setup_provider(provider_store, lambda r: called.append(r) or httpx.Response(200))
    large = {"name": "large", "description": "x" * 40000, "parameters": {"type": "object"}}
    tools = [{"type": "function", "function": large}]
    with pytest.raises(UserError, match="context"):
        service.converse(
            model, [{"role": "user", "content": "hello"}], tools, Context(), lambda *_: None
        )
    assert not called


def test_usage_save_failure_releases_concurrency_slot(provider_store, monkeypatch):
    service, public, model = setup_provider(
        provider_store, lambda r: httpx.Response(200, text=success_events())
    )
    original = provider_store.put

    def fail_completion(kind, record):
        if kind == "provider_usage" and record["status"] == "completed":
            raise RuntimeError("disk full")
        return original(kind, record)

    monkeypatch.setattr(provider_store, "put", fail_completion)
    with pytest.raises(OutcomeUnknown, match="could not be saved"):
        service.reply(model, snapshot(), SETTINGS, Context(), lambda *_: None)
    assert service.active[public["id"]] == 0
    assert service.usage()[0]["status"] == "reserved"


def test_rotation_cleanup_is_replayed_without_touching_new_key(provider_store, monkeypatch):
    service, public, _ = setup_provider(provider_store, lambda r: httpx.Response(200))
    old = provider_store.get("provider_connection", public["id"])["credential_ref"]
    remove = service.vault.delete
    monkeypatch.setattr(service.vault, "delete", lambda *_: (_ for _ in ()).throw(UserError("locked")))
    service.replace_key(public["id"], ReplaceKey(api_key="new-key", storage="session"))
    assert len(provider_store.list("credential_cleanup")) == 1
    monkeypatch.setattr(service.vault, "delete", remove)
    restarted = Providers(provider_store, SimpleNamespace(), vault=service.vault)
    assert not provider_store.list("credential_cleanup")
    assert old not in service.vault.memory and restarted.get(public["id"])["has_key"]


def test_unavailable_vault_cannot_claim_key_was_deleted():
    vault = CredentialVault("fake-test-only")
    vault.backend = None
    with pytest.raises(UserError, match="unavailable"):
        vault.delete("fake-reference", "system")


def test_a_model_without_tool_support_simply_answers(provider_store):
    seen = []
    service, public, model = setup_provider(
        provider_store,
        lambda r: seen.append(json.loads(r.content)) or httpx.Response(200, text=success_events()),
    )
    request = Connection.model_validate({key: public[key] for key in Connection.model_fields})
    request.models[0].tools = False
    service.update(public["id"], request)
    tool = {"type": "function", "function": {"name": "test", "parameters": {"type": "object"}}}
    reply = service.converse(
        model, [{"role": "user", "content": "hi"}], [tool], Context(), lambda *_: None
    )
    assert reply["content"] == "hello" and not seen[0].get("tools")
