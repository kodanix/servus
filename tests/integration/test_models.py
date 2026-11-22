from types import SimpleNamespace

import pytest

from servus.core.config import UserError
from servus.modules.images.schemas import GenerateRequest
from servus.modules.models.image_imports import ModelLibrary, parse_source, select_files
from servus.runtime.engines.image import generation_settings


@pytest.mark.parametrize(
    "value",
    [
        "https://evil.example/model",
        "http://huggingface.co/a/b",
        "../model",
        "a/b/../c",
        "https://huggingface.co/a/b/blob/main/../secret",
    ],
)
def test_hub_parser_rejects_nonhub_and_traversal(value):
    with pytest.raises(UserError):
        parse_source(value)


def test_hub_parser_pins_file_revision():
    assert parse_source("https://huggingface.co/owner/model/blob/v2/nested/weights.safetensors") == (
        "owner/model",
        "v2",
        "nested/weights.safetensors",
    )


def test_download_selection_excludes_code_pickle_duplicate_and_root_weights():
    files = [
        "model_index.json",
        "README.md",
        "LICENSE",
        "exploit.py",
        "full-checkpoint.safetensors",
        "unet/diffusion_pytorch_model.safetensors",
        "unet/diffusion_pytorch_model.fp16.safetensors",
        "unet/diffusion_pytorch_model.bin",
        "text_encoder/model.safetensors",
        "tokenizer/vocab.json",
        "unet/config.json",
        "unrelated/data.safetensors",
    ]
    selected, variant = select_files([SimpleNamespace(rfilename=f) for f in files])
    assert variant == "fp16"
    assert "unet/diffusion_pytorch_model.fp16.safetensors" in selected
    assert "text_encoder/model.safetensors" in selected
    assert not any(f.endswith((".py", ".bin")) for f in selected)
    assert "unet/diffusion_pytorch_model.safetensors" not in selected
    assert "full-checkpoint.safetensors" not in selected


def test_schnell_uses_distilled_defaults_and_sd_uses_smaller_canvas():
    request = GenerateRequest(model_id="x", prompt="lake", aspect="landscape")
    fast = generation_settings({"family": "flux", "name": "FLUX.1-schnell"}, request)
    assert fast["guidance_scale"] == 0 and fast["num_inference_steps"] == 4
    small = generation_settings({"family": "sd", "name": "test"}, request)
    assert small["width"] == 768 and small["height"] == 512


def test_downloader_resumes_and_checks_bytes(monkeypatch, app, tmp_path):
    destination = tmp_path / "unet"
    destination.mkdir()
    (destination / "model.safetensors.part").write_bytes(b"abc")
    observed = {}

    class Response:
        status_code = 206
        headers = {"Content-Range": "bytes 3-5/6"}

        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def raise_for_status(self):
            pass

        def iter_content(self, chunk_size):
            yield b"def"

    def get(url, **kwargs):
        observed.update(kwargs)
        return Response()

    class Context:
        def check(self):
            pass

        def update(self, *args):
            pass

    monkeypatch.setattr("servus.infrastructure.huggingface.downloads.requests.get", get)
    library = ModelLibrary(app.state.store)
    library.downloader.download(
        "a/b",
        "revision",
        ["unet/model.safetensors"],
        {"unet/model.safetensors": 6},
        tmp_path,
        False,
        Context(),
    )
    assert observed["headers"]["Range"] == "bytes=3-"
    assert (destination / "model.safetensors").read_bytes() == b"abcdef"
    assert not (destination / "model.safetensors.part").exists()
