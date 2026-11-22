import time

import pytest

from servus.core.config import UserError
from servus.modules.insights.benchmark import CASES, SUITE, fingerprint, score


def test_score_is_measured_uncapped_and_scales_with_speed():
    assert score(dict.fromkeys(CASES, 0.01)) == 1000
    assert score(dict.fromkeys(CASES, 0.005)) == 2000
    assert score(dict.fromkeys(CASES, 0.000001)) == 10_000_000
    assert score({"matrix": 0.001, "vector": 0.01, "copy": 0.1}) == 1000
    for invalid in [{}, {"matrix": 0.1}, dict.fromkeys(CASES, 0), dict.fromkeys(CASES, float("nan"))]:
        with pytest.raises(UserError):
            score(invalid)


def test_hardware_run_persists_raw_result_and_ignores_other_hardware(app, client, monkeypatch):
    profile = app.state.hardware.profile()
    assert profile["score"] is None
    result = {
        "suite": SUITE,
        "score": 4500,
        "devices": [{"device": "cpu", "score": 4500, "cases": []}],
        "device": "cpu",
        "warnings": [],
    }
    runtime = app.state.hardware_benchmarks.runtime
    calls = []
    monkeypatch.setattr(runtime, "unload", lambda **kwargs: calls.append(kwargs))
    monkeypatch.setattr(runtime, "call", lambda *args: result)
    job = client.post("/api/insights/benchmark", json={}).json()
    assert job["lane"] == "compute"
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        final = app.state.store.get("job", job["id"])
        if final["status"] not in {"queued", "running"}:
            break
        time.sleep(0.01)
    assert final["status"] == "completed"
    saved = client.get("/api/insights/benchmarks").json()[0]
    assert saved["fingerprint"] == fingerprint(profile)
    assert (app.state.store.settings.data_dir / "benchmarks" / f"hardware-{saved['id']}.json").exists()
    assert app.state.hardware.profile()["score"] == 4500
    assert calls[-1] == {"force": True}
    app.state.store.put("hardware_benchmark", {**saved, "fingerprint": "another-pc"})
    assert app.state.hardware.profile()["score"] is None
    assert client.get("/api/insights/benchmarks").json()[0]["score"] == 4500
