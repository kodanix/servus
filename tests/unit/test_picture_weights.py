"""Picture models are recognised before the large PyTorch component exists on the computer."""

import subprocess
import sys

import numpy as np
import pytest
from safetensors.numpy import save_file

from servus.core.config import UserError
from servus.modules.models.image_imports import family_from_file


def weights(path, name):
    save_file({name: np.zeros((2, 2), dtype=np.float32)}, str(path), metadata={"format": "pt"})
    return path


def test_the_family_is_read_from_the_file(tmp_path):
    model = weights(tmp_path / "model.safetensors", "cond_stage_model.weight")
    lora = weights(tmp_path / "lora.safetensors", "lora_te2_weight.lora_down")
    assert family_from_file(model, "model", "auto") == "sd"
    assert family_from_file(lora, "lora", "auto") == "sdxl"
    with pytest.raises(UserError, match="LoRA add-on"):
        family_from_file(lora, "model", "auto")


def test_damaged_files_are_refused(tmp_path):
    whole = weights(tmp_path / "model.safetensors", "cond_stage_model.weight").read_bytes()
    for name, content in {"cut": whole[:-4], "empty": b"", "page": b"<html>not a model</html>"}.items():
        broken = tmp_path / f"{name}.safetensors"
        broken.write_bytes(content)
        with pytest.raises(UserError, match="readable safetensors"):
            family_from_file(broken, "model", "auto")


def test_it_works_without_pytorch(tmp_path):
    model = weights(tmp_path / "model.safetensors", "cond_stage_model.weight")
    code = (
        "import sys; from pathlib import Path; sys.modules['torch'] = None\n"
        "from servus.modules.models.image_imports import family_from_file\n"
        "print(family_from_file(Path(sys.argv[1]), 'model', 'auto'))"
    )
    done = subprocess.run(
        [sys.executable, "-c", code, str(model)], capture_output=True, text=True, check=True
    )
    assert done.stdout.strip() == "sd"
