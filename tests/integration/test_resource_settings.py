from types import SimpleNamespace

from servus.core.resource_policy import ResourcePreference
from servus.infrastructure.persistence.resource_settings import ResourceSettings
from servus.infrastructure.persistence.store import Store
from servus.runtime.engines import gguf


def test_resource_preference_defaults_persists_and_does_not_start_jobs(client, app):
    before = len(app.state.store.list("job"))
    initial = client.get("/api/system/resources").json()
    assert initial["level"] == "moderate" and initial["memory_percent"] == 65
    assert client.put("/api/system/resources", json={"level": "unlimited"}).status_code == 422
    assert (
        client.put("/api/system/resources", json={"level": "high", "memory_percent": 100}).status_code == 422
    )
    saved = client.put("/api/system/resources", json={"level": "high"})
    assert saved.status_code == 200 and saved.json()["memory_percent"] == 90
    reopened = Store(app.state.store.settings, recover=False)
    try:
        assert ResourceSettings(reopened).policy().level == "high"
    finally:
        reopened.close()
    assert len(app.state.store.list("job")) == before


def test_gguf_reloads_for_new_budget_but_preserves_model_thread_overrides(app, monkeypatch):
    store = app.state.store
    preferences = ResourceSettings(store)
    calls = []
    engine = gguf.GgufEngine(store)
    monkeypatch.setattr(gguf.os, "cpu_count", lambda: 20)

    def plan(model, options, directory, *, policy):
        calls.append(policy.level)
        return {"context_window": 4096, "gpu_layers": 4, "resource_level": policy.level}

    monkeypatch.setattr(gguf, "plan_context", plan)
    starts = []
    engine.server = SimpleNamespace(
        close=lambda: None, start=lambda model, config, context: starts.append(config.copy())
    )
    context = SimpleNamespace(update=lambda *args: None)
    model = {"id": "preset-model", "runtime_config": {"threads": 16}, "context_window": 32768}
    options = {"context_mode": "auto"}
    preferences.update(ResourcePreference(level="low"))
    engine.load(model, context, options)
    engine.load(model, context, options)
    assert calls == ["low"] and starts[0]["threads"] == 8
    preferences.update(ResourcePreference(level="high"))
    engine.load(model, context, options)
    assert calls == ["low", "high"] and starts[1]["threads"] == 16
    assert model["runtime_config"]["threads"] == 16


def test_preview_does_not_reuse_a_context_allocated_under_a_different_preset(client, app):
    from servus.core.model_execution import allocation_options

    app.state.chats.memory_status = lambda: {
        "loaded_id": "resident",
        "context_plan": {
            "allocation": allocation_options({}),
            "resource_level": "low",
        },
    }
    app.state.chats.resolve_model = lambda *args: {"id": "resident"}
    response = client.post("/api/text/context/preview", json={"model_id": "resident"})
    assert response.status_code == 400
    assert "Unload" in response.json()["detail"]
