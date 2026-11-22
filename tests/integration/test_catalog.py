import time
from types import SimpleNamespace

import pytest

from servus.core.config import UserError
from servus.modules.models.catalog.metadata import evaluations, fit, normalize
from servus.modules.models.catalog.provider import HubCatalog


def metadata(repo="example/chat", task="text-generation", **changes):
    return {
        "id": repo,
        "sha": "a" * 40,
        "pipeline_tag": task,
        "config": {"model_type": "qwen3"},
        "cardData": {"license": "apache-2.0"},
        "downloads": 4321,
        "siblings": [
            {"rfilename": n, "size": size}
            for n, size in [("config.json", 30), ("tokenizer_config.json", 50), ("model.safetensors", 1000)]
        ],
        **changes,
    }


def finish(app, job):
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        result = app.state.store.get("job", job["id"])
        if result["status"] not in {"queued", "running"}:
            return result
        time.sleep(0.01)
    raise AssertionError("Catalog job did not finish")


def test_metadata_sizes_task_labels_and_uncapped_evaluations():
    raw = metadata()
    raw["model-index"] = [
        {
            "results": [
                {
                    "dataset": {"name": "Example", "split": "test"},
                    "metrics": [
                        {"name": "Score", "value": 1350.5},
                        {"value": "nan"},
                        {"value": True},
                        {"value": None},
                    ],
                }
            ]
        }
    ]
    record = normalize(raw)
    assert record["runner"] == "text" and record["download_bytes"] == 1080
    assert record["evaluations"][0]["value"] == 1350.5
    assert len(record["evaluations"]) == 1 and "test" in record["evaluations"][0]["key"]
    assert not record["evaluations"][0]["verified"]
    assert normalize(metadata(task="text-to-speech"))["runner"] is None
    assert normalize(metadata(task="text-to-speech"))["task_label"] == "Text to speech"
    assert normalize(metadata(siblings=[{"rfilename": "model.gguf"}]))["weight_bytes"] is None
    assert evaluations({"model-index": [{"results": None}, {"results": [{"dataset": "bad"}]}]}) == []
    hardware = {"gpu": {"total_bytes": 8 * 1024**3}, "ram_available": 16 * 1024**3}
    assert fit(record, hardware)["recommended"]
    assert not fit({**record, "gated": True}, hardware)["recommended"]
    assert not fit({**record, "download_bytes": None}, hardware)["recommended"]


def test_refresh_is_download_work_and_offline_keeps_cache(app, client, monkeypatch):
    provider = app.state.catalog.provider
    monkeypatch.setattr(provider, "inspect", lambda repo: metadata(repo))
    response = client.post("/api/catalog/refresh", json={"repos": ["example/chat"]})
    assert response.status_code == 202 and response.json()["lane"] == "download"
    assert finish(app, response.json())["status"] == "completed"
    entry = client.get("/api/catalog").json()["items"][0]
    assert entry["repo"] == "example/chat"
    monkeypatch.setattr(provider, "inspect", lambda repo: (_ for _ in ()).throw(UserError("Offline")))
    failed = finish(app, client.post("/api/catalog/refresh", json={"repos": ["example/chat"]}).json())
    assert failed["status"] == "failed"
    status = client.get("/api/catalog").json()
    assert status["items"][0]["revision"] == entry["revision"]
    assert status["state"]["errors"][0]["message"] == "Offline"
    monkeypatch.setattr(provider, "inspect", lambda repo: metadata(repo, sha="b" * 40))
    assert finish(app, app.state.jobs.retry(failed["id"]))["status"] == "completed"
    assert client.get("/api/catalog").json()["items"][0]["revision"] == "b" * 40
    assert client.put("/api/catalog/preferences", json={"auto_refresh": False}).status_code == 200
    assert not client.get("/api/catalog").json()["preferences"]["auto_refresh"]


def test_partial_refresh_search_and_malformed_metadata(app, client, monkeypatch):
    provider = app.state.catalog.provider
    monkeypatch.setattr(provider, "search", lambda query, task, limit: ["example/chat", "example/broken"])
    monkeypatch.setattr(
        provider,
        "inspect",
        lambda repo: metadata(repo, config="invalid") if "broken" in repo else metadata(repo),
    )
    result = finish(
        app,
        client.post(
            "/api/catalog/refresh", json={"query": "example", "task": "text-generation", "search": True}
        ).json(),
    )
    assert result["status"] == "completed" and result["result"]["updated"] == 1
    assert result["result"]["errors"][0]["repo"] == "example/broken"
    assert client.post("/api/catalog/refresh", json={"task": "not-a-task"}).status_code == 400


def test_download_uses_pinned_revision_existing_lane_and_redacts_token(app, client, monkeypatch):
    from servus.modules.models.catalog.routes import catalog_router
    from servus.modules.models.service import ModelImports

    captured = []
    importer = SimpleNamespace(
        import_hub=lambda request, context: captured.append(request) or {"model_id": "imported"}
    )
    # Route on a small isolated FastAPI instance uses the actual app job queue and store.
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    api = FastAPI()
    api.include_router(catalog_router(app.state.catalog, ModelImports(app.state.jobs, importer, importer)))
    app.state.store.put("catalog_model", normalize(metadata()))
    with TestClient(api) as http:
        job = http.post(
            "/api/catalog/install", json={"repo": "example/chat", "token": "private-test-token"}
        ).json()
    result = finish(app, job)
    assert result["status"] == "completed" and result["lane"] == "download"
    assert captured[0].source.endswith("/tree/" + "a" * 40)
    assert captured[0].token == "private-test-token"
    assert "private-test-token" not in str(app.state.store.list("job"))


def test_provider_rejects_mismatched_response(monkeypatch):
    provider = HubCatalog()
    monkeypatch.setattr(provider, "get", lambda *args: {"id": "wrong/model"})
    with pytest.raises(UserError, match="unexpected metadata"):
        provider.inspect("example/chat")
