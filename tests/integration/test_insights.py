import os
import time
from pathlib import Path

from servus.core.identity import now
from servus.modules.insights.hardware import guidance


def test_storage_counts_nested_model_and_image_once_with_paths(client, app):
    project = client.post("/api/projects", json={"name": "Measured project"}).json()
    folder = Path(project["folder"])
    weights = folder / "my-model"
    weights.mkdir()
    (weights / "weights.safetensors").write_bytes(b"x" * 1234)
    app.state.store.put("model", {"id": "measured-model", "name": "Measured model", "path": str(weights)})
    image = folder / "outputs" / "one.png"
    image.write_bytes(b"p" * 57)
    app.state.store.put(
        "output",
        {
            "id": "one",
            "project_id": project["id"],
            "filename": "one.png",
            "settings": {"width": 512, "height": 768},
        },
    )
    result = app.state.insights.scan()
    model = next(r for r in result["rows"] if r.get("model_id") == "measured-model")
    output = next(r for r in result["rows"] if r.get("output_id") == "one")
    assert model["size_bytes"] == 1234 and model["file_count"] == 1
    assert output["size_bytes"] == 57 and output["width"] == 512 and output["height"] == 768
    assert output["path"] == str(image)
    assert result["size_bytes"] == sum(c["size_bytes"] for c in result["categories"])
    assert result["size_bytes"] == sum(r["size_bytes"] for r in result["rows"])
    assert model["disk_bytes"] >= 1234
    # No inference or destructive cleanup is triggered by inspection.
    assert app.state.store.list("job") == []
    assert (weights / "weights.safetensors").read_bytes() == b"x" * 1234


def test_storage_hardlink_aliases_missing_paths_and_snapshot(client, app, tmp_path):
    original, alias = tmp_path / "one.bin", tmp_path / "two.bin"
    original.write_bytes(b"m" * 321)
    os.link(original, alias)
    for index, path in enumerate([original, alias, tmp_path / "missing"]):
        app.state.store.put("model", {"id": str(index), "name": str(index), "path": str(path)})
    assert client.post("/api/insights/scan", json={}).status_code == 202
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        report = client.get("/api/insights/storage").json()
        if report["status"] != "scanning":
            break
        time.sleep(0.02)
    assert report["status"] == "ready"
    models = [r for r in report["snapshot"]["rows"] if "model_id" in r]
    assert sum(r["size_bytes"] for r in models) == 321
    assert sum(r["shared_bytes"] for r in models) == 321
    assert next(r for r in models if r["model_id"] == "2")["missing"]
    assert client.get("/api/insights/history").json()
    assert client.post("/api/insights/items/unregistered/open").status_code == 400


def test_usage_reports_actual_metadata_and_missing_token_coverage(client, app):
    app.state.store.put(
        "output",
        {
            "id": "image",
            "created_at": now(),
            "model_name": "Image model",
            "seconds": 2.5,
            "settings": {"width": 1024, "height": 1024},
        },
    )
    app.state.store.put(
        "chat",
        {
            "id": "chat",
            "archived": True,
            "messages": [
                {
                    "role": "assistant",
                    "status": "completed",
                    "model_id": "text",
                    "created_at": now(),
                    "input_tokens": 10,
                    "output_tokens": 20,
                },
                {"role": "assistant", "status": "completed", "model_id": "text", "created_at": now()},
                {"role": "assistant", "status": "failed"},
            ],
        },
    )
    app.state.store.put("training", {"id": "trained"})
    report = client.get("/api/insights/usage").json()
    assert report["images"] == 1 and report["replies"] == 2
    assert report["output_tokens"] == 20 and report["measured_replies"] == 1
    assert report["training_runs"] == 1
    assert report["dimensions"] == [{"name": "1024 \u00d7 1024", "count": 1}]
    assert sum(d["images"] for d in report["daily"]) == 1


def test_hardware_score_and_starter_are_explained_and_warnings_opt_in(client, app, monkeypatch):
    low = guidance(8, 0, 4)
    high = guidance(64, 16, 16)
    assert low["starter"]["repo"] == "Qwen/Qwen3-0.6B"
    assert high["starter"]["repo"] == "Qwen/Qwen3-4B"
    assert low["score"] is high["score"] is None
    assert "measured" in high["method"].lower()
    assert guidance(24, 0, 8)["starter"]["repo"] == "Qwen/Qwen3-1.7B"
    app.state.store.put("model", {"id": "large", "name": "Large", "family": "flux"})
    assert client.get("/api/insights/warnings/large?kind=image").json()["warnings"] == []
    client.put("/api/insights/preferences", json={"warnings_enabled": True})
    monkeypatch.setattr(
        app.state.hardware, "profile", lambda: {"gpu": {"total_bytes": 0}, "ram_available": 4 * 1024**3}
    )
    assert client.get("/api/insights/warnings/large?kind=image").json()["warnings"]
    client.put("/api/insights/preferences", json={"warnings_enabled": False})
    assert client.get("/api/insights/warnings/large?kind=image").json()["warnings"] == []


def test_assistant_insights_preserves_facts_without_bulk_chart_data(client, app, monkeypatch):
    import json

    monkeypatch.setattr(
        app.state.insights,
        "usage",
        lambda: {
            "images": 15,
            "replies": 20,
            "output_tokens": 100,
            "daily": [{"date": "example", "images": 1}] * 1000,
            "models": [{"id": "example"}] * 1000,
            "dimensions": [],
        },
    )
    app.state.insights.state["snapshot"] = {
        "size_bytes": 12345,
        "disk_bytes": 16384,
        "scanned_at": now(),
        "rows": [{"path": "not-needed-in-chat"}] * 1000,
    }
    report = app.state.app_tools.invoke("workspace_insights", {}, {"source": "mcp"})
    assert report["hardware"]["starter"]["repo"].startswith("Qwen/Qwen3-")
    assert report["usage"]["images"] == 15 and report["storage"]["disk_bytes"] == 16384
    assert len(json.dumps(report)) < 6000
