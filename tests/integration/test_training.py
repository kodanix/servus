import hashlib
import json
import struct
import threading
import time
from pathlib import Path
from types import SimpleNamespace

import pytest
from PIL import Image

from servus.core.config import Cancelled, UserError
from servus.runtime.engines.training import training_crop


def test_generation_loads_local_adapter_with_an_explicit_offline_filename(app, training_data, monkeypatch):
    from servus.modules.images.schemas import GenerateRequest
    from servus.runtime.engines.image import ImageEngine

    folder = training_data[1]
    path = folder / "local-lora.safetensors"
    write_weights(path)
    app.state.store.put(
        "model", {"id": "local-lora", "name": "Local", "kind": "lora", "family": "sdxl", "path": str(path)}
    )
    loaded = {}

    class Pipeline:
        def load_lora_weights(self, folder, **options):
            loaded.update(folder=folder, **options)

        def set_adapters(self, *args, **kwargs):
            pass

        def unload_lora_weights(self):
            loaded["unloaded"] = True

        def __call__(self, **kwargs):
            return SimpleNamespace(images=[Image.new("RGB", (64, 64))])

    engine = ImageEngine(app.state.store)
    engine.pipeline = Pipeline()
    monkeypatch.setattr(engine, "_load", lambda *args: engine.pipeline)
    context = SimpleNamespace(check=lambda: None, update=lambda *args, **kwargs: None)
    engine.generate(
        training_data[0]["id"], GenerateRequest(model_id="base", lora_id="local-lora", prompt="test"), context
    )
    assert loaded["folder"] == str(folder)
    assert loaded["weight_name"] == path.name
    assert loaded["local_files_only"] and loaded["use_safetensors"] and loaded["unloaded"]


@pytest.fixture
def training_data(client, app, tmp_path, monkeypatch):
    monkeypatch.setattr("servus.modules.training.service.capabilities", lambda: {"ready": True})
    project = client.post("/api/projects", json={"name": "Training tests"}).json()
    source = tmp_path / "source"
    source.mkdir()
    Image.new("RGB", (96, 128), "orange").save(source / "one.png")
    Image.new("RGB", (128, 96), "navy").save(source / "two.png")
    (source / "one.txt").write_text("a caption from the source", encoding="utf-8")
    model = {
        "id": "base",
        "name": "Test base",
        "kind": "model",
        "family": "sdxl",
        "format": "diffusers",
        "path": str(source),
        "license": "mit",
    }
    app.state.store.put("model", model)
    response = client.post(
        "/api/training/datasets",
        json={
            "project_id": project["id"],
            "path": str(source),
            "name": "Examples",
            "default_caption": "a shared caption",
        },
    )
    assert response.status_code == 201
    return project, source, response.json()


def payload(training_data, **changes):
    project, _, dataset = training_data
    return {
        "project_id": project["id"],
        "model_id": "base",
        "dataset_id": dataset["id"],
        "name": "Test LoRA",
        "steps": 2,
        **changes,
    }


def wait_run(client, run_id):
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        record = client.get(f"/api/training/runs/{run_id}").json()
        if record["status"] not in {"running", "queued"}:
            return record
        time.sleep(0.02)
    raise AssertionError("Training test did not terminate")


def write_weights(path):
    header = json.dumps(
        {"unet.to_q.lora.down.weight": {"dtype": "F32", "shape": [1], "data_offsets": [0, 4]}}
    ).encode()
    header += b" " * (-len(header) % 8)
    path.write_bytes(struct.pack("<Q", len(header)) + header + struct.pack("<f", 0.5))


class SuccessfulRunner:
    def fit(self, model, dataset, config, folder, context, report):
        for step in (1, 2):
            report(step=step, loss=0.8 / step, elapsed_seconds=step)
        path = folder / "lora.safetensors"
        write_weights(path)
        report(checkpoint_path=str(path), checkpoint_step=2)
        return path


def test_dataset_copies_captions_and_preserves_source_files(client, training_data):
    _, source, dataset = training_data
    before = {path: hashlib.sha256(path.read_bytes()).hexdigest() for path in source.iterdir()}
    assert [item["caption"] for item in dataset["items"]] == ["a caption from the source", "a shared caption"]
    first = dataset["items"][0]
    response = client.put(
        f"/api/training/datasets/{dataset['id']}/captions",
        json={"captions": {first["id"]: "edited only in Servus"}},
    )
    assert response.status_code == 200
    assert (
        json.loads((Path(dataset["folder"]) / "dataset.json").read_text())["items"][0]["caption"]
        == "edited only in Servus"
    )
    assert all(hashlib.sha256(path.read_bytes()).hexdigest() == digest for path, digest in before.items())
    assert (
        client.get(f"/api/training/datasets/{dataset['id']}/images/{first['id']}").headers["content-type"]
        == "image/jpeg"
    )
    assert client.get(f"/api/training/datasets/{dataset['id']}/images/not-in-dataset").status_code == 400
    assert (
        client.put(
            f"/api/training/datasets/{dataset['id']}/captions", json={"captions": {"unknown": "test"}}
        ).status_code
        == 400
    )


def test_dataset_rejects_bad_folders_and_reports_unreadable_images(client, training_data, tmp_path):
    project, source, _ = training_data
    request = {"project_id": project["id"], "name": "Check", "path": str(tmp_path / "missing")}
    assert client.post("/api/training/datasets", json=request).status_code == 400
    (source / "bad.jpg").write_bytes(b"not an image")
    request["path"] = str(source)
    result = client.post("/api/training/datasets", json=request).json()
    assert len(result["items"]) == 2 and result["rejected"][0]["name"] == "bad.jpg"


def test_training_requires_captions_compatible_model_and_matching_project(client, app, training_data):
    project, _, dataset = training_data
    first = dataset["items"][0]
    client.put(f"/api/training/datasets/{dataset['id']}/captions", json={"captions": {first["id"]: ""}})
    assert "caption" in client.post("/api/training/runs", json=payload(training_data)).json()["detail"]
    client.put(
        f"/api/training/datasets/{dataset['id']}/captions", json={"captions": {first["id"]: "restored"}}
    )
    other = client.post("/api/projects", json={"name": "Another"}).json()
    assert (
        client.post("/api/training/runs", json=payload(training_data, project_id=other["id"])).status_code
        == 400
    )
    model = app.state.store.get("model", "base")
    app.state.store.put("model", {**model, "family": "flux"})
    assert "FLUX" in client.post("/api/training/runs", json=payload(training_data)).json()["detail"]
    app.state.store.put("model", model)
    client.patch(f"/api/projects/{project['id']}", json={"archived": True})
    assert "Restore" in client.post("/api/training/runs", json=payload(training_data)).json()["detail"]
    assert client.get("/api/training/runs").json() == []


def test_completed_training_registers_adapter_and_portable_run_files(client, app, training_data):
    app.state.training.runner_factory = SuccessfulRunner
    response = client.post("/api/training/runs", json=payload(training_data))
    assert response.status_code == 202
    run = wait_run(client, response.json()["id"])
    assert run["status"] == "completed" and run["step"] == 2
    adapter = app.state.store.get("model", run["trained_model_id"])
    assert (
        adapter["base_model_id"] == "base" and adapter["source"] == "training" and adapter["kind"] == "lora"
    )
    assert {label["name"] for label in adapter["labels"]} >= {"SDXL", "LoRA", "FP32"}
    folder = Path(run["folder"])
    assert all(
        (folder / name).is_file()
        for name in ("run.json", "dataset.json", "base-model.json", "metrics.jsonl", "lora.safetensors")
    )
    assert len((folder / "metrics.jsonl").read_text().splitlines()) == 2
    assert client.get(f"/api/training/runs/{run['id']}/weights").status_code == 200
    assert client.post(f"/api/training/runs/{run['id']}/cancel").status_code == 400


def test_stop_training_keeps_partial_weights_and_does_not_register_finished_model(client, app, training_data):
    started = threading.Event()

    class WaitingRunner:
        def fit(self, model, dataset, config, folder, context, report):
            report(step=1, loss=0.5, elapsed_seconds=1)
            started.set()
            try:
                while True:
                    context.check()
                    time.sleep(0.01)
            except Cancelled:
                path = folder / "checkpoint.safetensors"
                write_weights(path)
                report(checkpoint_path=str(path), checkpoint_step=1)
                raise

    app.state.training.runner_factory = WaitingRunner
    response = client.post("/api/training/runs", json=payload(training_data)).json()
    assert started.wait(3)
    project = training_data[0]
    assert client.patch(f"/api/projects/{project['id']}", json={"archived": True}).status_code == 400
    client.post(f"/api/training/runs/{response['id']}/cancel")
    run = wait_run(client, response["id"])
    assert run["status"] == "cancelled" and Path(run["checkpoint_path"]).is_file()
    assert len(app.state.store.list("model")) == 1
    assert client.get(f"/api/training/runs/{run['id']}/weights").status_code == 200


def test_queued_run_uses_caption_snapshot_and_can_be_cancelled(client, app, training_data):
    gate = threading.Event()
    app.state.jobs.submit("test", "Occupy worker", lambda context: gate.wait(4))
    try:
        result = client.post("/api/training/runs", json=payload(training_data)).json()
        dataset = training_data[2]
        item = dataset["items"][0]
        client.put(
            f"/api/training/datasets/{dataset['id']}/captions",
            json={"captions": {item["id"]: "changed later"}},
        )
        snapshot = json.loads((Path(result["folder"]) / "dataset.json").read_text())
        assert snapshot["items"][0]["caption"] == "a caption from the source"
        client.post(f"/api/training/runs/{result['id']}/cancel")
    finally:
        gate.set()
    assert wait_run(client, result["id"])["status"] == "cancelled"


def test_bad_training_values_and_unavailable_engine_do_not_queue(client, training_data, monkeypatch):
    assert client.post("/api/training/runs", json=payload(training_data, steps=0)).status_code == 422
    assert client.post("/api/training/runs", json=payload(training_data, rank=7)).status_code == 422
    monkeypatch.setattr(
        "servus.modules.training.service.capabilities", lambda: {"ready": False, "reason": "No GPU"}
    )
    assert client.post("/api/training/runs", json=payload(training_data)).json()["detail"] == "No GPU"
    assert client.get("/api/training/runs").json() == []


def test_sdxl_crop_conditions_match_actual_crop():
    image, time_ids = training_crop(Image.new("RGB", (800, 400)), 512)
    assert image.size == (512, 512)
    assert time_ids == [400, 800, 0, 256, 512, 512]


def test_trained_lora_rejects_a_different_base_before_loading(app, training_data):
    from servus.modules.images.schemas import GenerateRequest
    from servus.runtime.engines.image import ImageEngine

    app.state.store.put(
        "model", {"id": "wrong", "kind": "lora", "family": "sdxl", "base_model_id": "another-base"}
    )
    engine = ImageEngine(app.state.store)
    with pytest.raises(UserError, match="base model it was trained on"):
        engine.generate(
            training_data[0]["id"], GenerateRequest(model_id="base", lora_id="wrong", prompt="test"), None
        )


def test_desktop_app_offers_training_before_its_libraries_are_downloaded(monkeypatch):
    from servus.modules.training import service

    found = lambda module: None if module == "torch" else object()  # noqa: E731
    monkeypatch.setattr(service.importlib.util, "find_spec", found)
    monkeypatch.setattr(service, "device_info", lambda: ("NVIDIA GeForce RTX 4070", 12.0))
    monkeypatch.delenv("SERVUS_MANAGED_RUNTIME", raising=False)
    assert not service.capabilities()["ready"]
    monkeypatch.setenv("SERVUS_MANAGED_RUNTIME", "1")
    assert service.capabilities()["ready"]
    monkeypatch.setattr(service, "device_info", lambda: ("CPU", None))
    assert service.capabilities()["reason"] == service.NEEDS_GPU
