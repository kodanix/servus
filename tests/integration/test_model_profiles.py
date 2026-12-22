import time
from types import SimpleNamespace

import pytest

from servus.core.config import UserError
from servus.modules.insights import model_benchmark


def test_folder_model_identity_detects_replaced_weights(tmp_path):
    weights = tmp_path / "model.safetensors"
    weights.write_bytes(b"original")
    model = {"id": "folder-model", "path": str(tmp_path), "revision": "local"}
    before = model_benchmark.model_identity(model)
    weights.write_bytes(b"replacement weights")
    assert model_benchmark.model_identity(model) != before


@pytest.mark.parametrize("fail_larger", [False, True])
def test_long_context_keeps_largest_verified_candidate(monkeypatch, tmp_path, fail_larger):
    monkeypatch.setattr(model_benchmark, "model_limits", lambda model: (131072, 20))
    targets = []

    def plan(model, options, data, **kwargs):
        target = options["context_limit"]
        targets.append(target)
        if target > 32768:
            if fail_larger:
                raise UserError("Not enough memory")
            return {"context_window": 4096, "gpu_layers": 60}
        return {"context_window": target, "gpu_layers": 40}

    monkeypatch.setattr(model_benchmark, "plan_context", plan)
    context = SimpleNamespace(check=lambda: None, update=lambda *args: None)
    plans = dict(model_benchmark.comparison_plans({}, tmp_path, context))
    assert plans["long-context"]["context_window"] == 32768
    assert plans["long-context"]["context_window"] >= plans["balanced"]["context_window"]
    assert targets == [4096, 16384, 32768, 65536]


def finish(app, job_id):
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        result = app.state.jobs.outcome(job_id)
        if result["status"] not in {"queued", "running"}:
            return result
        time.sleep(0.01)
    pytest.fail("Comparison did not finish")


@pytest.mark.parametrize("workload", ["short", "documents", "tools"])
def test_comparison_measures_each_configuration_and_applies_verified_result(
    client, app, monkeypatch, tmp_path, workload
):
    model_path = tmp_path / "model.gguf"
    model_path.write_bytes(b"fixture")
    model = {
        "id": "profile-model",
        "name": "Fixture",
        "path": str(model_path),
        "backend": "llama.cpp",
        "context_window": 32768,
        "max_output_tokens": 2048,
        "runtime_config": {"threads": 2, "gpu_layers": -1, "context_window": 8192},
    }
    app.state.store.put("text_model", model)
    monkeypatch.setattr(model_benchmark, "model_limits", lambda m: (32768, 20))
    import servus.modules.chat.memory as memory

    monkeypatch.setattr(memory, "model_limits", lambda m: (32768, 20))
    monkeypatch.setattr(
        model_benchmark,
        "plan_context",
        lambda m, options, data, **kwargs: {"context_window": options["context_limit"], "gpu_layers": 17},
    )
    monkeypatch.setattr(
        app.state.benchmarks.hardware,
        "profile",
        lambda: {"device": "fixture", "starter": {"repo": "fixture", "context": 4096}},
    )
    calls = []
    monkeypatch.setattr(app.state.benchmarks.runtime, "unload", lambda: None)

    def reply(model, snapshot, settings, context, progress):
        calls.append((model, settings))
        assert settings["context_mode"] == "manual"
        if workload == "documents":
            assert "Note 1:" in snapshot["content"] and len(snapshot["content"]) < 48100
        elif workload == "tools":
            assert "search_documents" in snapshot["content"] and "Do not execute" in snapshot["content"]
        else:
            assert snapshot["content"] == model_benchmark.PROMPT
        return {
            "load_seconds": 0.2,
            "first_token_seconds": 0.1,
            "decode_tokens_per_second": 50,
            "tokens_per_second": 40,
            "output_tokens": 96,
            "worker_peak_rss_bytes": 1000,
            "gpu_peak_bytes": 2000,
        }

    monkeypatch.setattr(app.state.benchmarks.engine, "reply", reply)
    job = client.post("/api/benchmarks/compare", json={"model_id": model["id"], "workload": workload}).json()
    assert finish(app, job["id"])["status"] == "completed"
    assert len(calls) == 6
    results = app.state.store.list("benchmark")
    assert {item["profile"] for item in results} == {"speed", "balanced", "long-context"}
    assert all(item["measured"] and len(item["samples"]) == 2 for item in results)
    assert all(item["workload"] == workload for item in results)
    chat = client.post("/api/text/chats", json={"model_id": model["id"], "assistant_enabled": False}).json()
    chosen = next(item for item in results if item["profile"] == "balanced")
    response = client.post(f"/api/benchmarks/{chosen['id']}/chats/{chat['id']}")
    assert response.status_code == 200, response.text
    assert response.json()["context_window"] == 16384
    assert response.json()["context_mode"] == "manual"
    assert app.state.store.get("text_model", model["id"])["runtime_config"]["gpu_layers"] == 17
    assert chosen["resource_level"] == "moderate"
    client.put("/api/system/resources", json={"level": "low"})
    assert client.post(f"/api/benchmarks/{chosen['id']}/chats/{chat['id']}").status_code == 400
    client.put("/api/system/resources", json={"level": "moderate"})
    model_path.write_bytes(b"replaced weights")
    assert client.post(f"/api/benchmarks/{chosen['id']}/chats/{chat['id']}").status_code == 400


def test_failed_profile_is_never_labeled_measured(client, app, monkeypatch, tmp_path):
    model = {"id": "failed-profile", "name": "Fixture", "path": str(tmp_path)}
    app.state.store.put("text_model", model)
    monkeypatch.setattr(model_benchmark, "model_limits", lambda m: (8192, 1))
    monkeypatch.setattr(
        model_benchmark,
        "plan_context",
        lambda m, options, data, **kwargs: {"context_window": options["context_limit"]},
    )
    monkeypatch.setattr(app.state.benchmarks.hardware, "profile", lambda: {})
    monkeypatch.setattr(app.state.benchmarks.runtime, "unload", lambda: None)

    def fail(*args):
        raise UserError("Not enough memory")

    monkeypatch.setattr(app.state.benchmarks.engine, "reply", fail)
    job = client.post("/api/benchmarks/compare", json={"model_id": model["id"]}).json()
    assert finish(app, job["id"])["status"] == "completed"
    results = app.state.store.list("benchmark")
    assert len(results) == 3
    assert all(not item["measured"] and item["error"] == "Not enough memory" for item in results)
