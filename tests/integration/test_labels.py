import json
import struct
from types import SimpleNamespace

import numpy as np
from safetensors.numpy import save_file

from servus.modules.models.image_imports import ModelLibrary
from servus.modules.models.labels import annotate, header_metadata
from servus.modules.models.schemas import HubImport, LocalImport


class Context:
    def check(self):
        pass

    def update(self, *args):
        pass


def test_local_lora_import_labels_metadata_and_precision(app, tmp_path):
    path = tmp_path / "unhelpful-name.safetensors"
    save_file(
        {"lora_te2.layer.lora_down.weight": np.zeros((2, 2), dtype=np.float16)},
        str(path),
        metadata={"modelspec.tags": "anime, illustration", "ss_tag_frequency": '{"secret prompt": 1}'},
    )
    model = app.state.library.import_local(LocalImport(path=str(path), kind="lora"), Context())
    labels = {label["name"]: label["source"] for label in model["labels"]}
    assert labels == {
        "SDXL": "detected",
        "LoRA": "detected",
        "Safetensors": "detected",
        "FP16": "detected",
        "anime": "publisher",
        "illustration": "publisher",
    }
    assert "secret" not in json.dumps(model)
    assert model["path"] == str(path)


def test_existing_models_get_labels_offline_without_new_ids(app, tmp_path):
    folder = tmp_path / "model"
    folder.mkdir()
    (folder / "README.md").write_text(
        "---\ntags:\n- ultra-realistic\n- distilled-model\nlicense: apache-2.0\n---\nModel card"
    )
    app.state.store.put(
        "model",
        {
            "id": "original",
            "path": str(folder),
            "name": "Keep me",
            "family": "sdxl",
            "kind": "model",
            "format": "diffusers",
        },
    )
    ModelLibrary(app.state.store)
    model = app.state.store.get("model", "original")
    assert {label["name"] for label in model["labels"]} >= {"SDXL", "Base model", "ultra-realistic"}
    assert model["name"] == "Keep me" and model["id"] == "original"
    assert len(app.state.store.list("model")) == 1


def test_hub_import_retains_publisher_tags_and_pinned_revision(app, monkeypatch, tmp_path):
    config = tmp_path / "config.json"
    config.write_text('{"_class_name":"StableDiffusionXLPipeline"}')
    paths = ["model_index.json", "unet/model.safetensors"]
    info = SimpleNamespace(
        siblings=[SimpleNamespace(rfilename=p, size=0) for p in paths],
        sha="a" * 40,
        card_data={"license": "mit", "tags": ["illustration"]},
        tags=["text-to-image", "nsfw", "license:mit"],
        gated=False,
    )
    monkeypatch.setattr(
        "servus.modules.models.image_imports.HfApi",
        lambda **kw: SimpleNamespace(model_info=lambda *a, **kw: info),
    )
    monkeypatch.setattr("servus.modules.models.image_imports.hf_hub_download", lambda *a, **kw: str(config))

    def download(repo, revision, files, sizes, target, token, context):
        (target / "unet").mkdir()
        save_file({"weight": np.zeros((2, 2), dtype=np.float32)}, str(target / "unet/model.safetensors"))

    monkeypatch.setattr(app.state.library.downloader, "download", download)
    model = app.state.library.import_hub(HubImport(source="owner/model"), Context())
    labels = {label["name"]: label["source"] for label in model["labels"]}
    assert labels["FP32"] == "detected" and labels["nsfw"] == "publisher"
    assert "sfw" not in labels and "license:mit" not in labels
    assert model["revision"] == info.sha
    refreshed = app.state.library.refresh_labels(model["id"])
    assert refreshed["labels"] == model["labels"]


def test_no_labels_inferred_from_name_and_malformed_headers_are_bounded(tmp_path):
    path = tmp_path / "uncensored-anime.safetensors"
    path.write_bytes(struct.pack("<Q", 2**50))
    assert header_metadata(path) == ({}, set())
    model = annotate(
        {"path": str(path), "name": path.stem, "kind": "model", "family": "sd", "format": "single"}
    )
    assert not any(label["category"] == "tag" for label in model["labels"])
    assert next(label for label in model["labels"] if label["category"] == "family")["source"] == "import"
    path.write_bytes(struct.pack("<Q", 2) + b"[]")
    assert header_metadata(path) == ({}, set())
