"""Dense Transformers projection from tensor shapes and architecture dimensions."""

import json
import math
from functools import lru_cache
from pathlib import Path

from servus.core.config import UserError


def parameter_count(folder):
    files = tuple(
        (str(p), p.stat().st_size, p.stat().st_mtime_ns) for p in sorted(Path(folder).glob("*.safetensors"))
    )
    return _parameter_count(files)


@lru_cache(maxsize=32)
def _parameter_count(files):
    count = 0
    seen = set()
    for filename, _, _ in files:
        with open(filename, "rb") as stream:
            length = int.from_bytes(stream.read(8), "little")
            if not 0 < length <= 64 * 1024**2:
                raise UserError("Invalid tensor header; automatic context is unavailable.")
            header = json.loads(stream.read(length))
        for name, tensor in header.items():
            if name == "__metadata__":
                continue
            if name in seen or tensor.get("dtype") not in {"F16", "BF16", "F32", "F64"}:
                raise UserError(
                    "Automatic Transformers sizing requires unquantized, nonduplicate tensors. Choose manual settings for this format."
                )
            shape = tensor.get("shape")
            if (
                not isinstance(shape, list)
                or len(shape) > 16
                or any(type(size) is not int or size < 0 for size in shape)
            ):
                raise UserError("Invalid tensor shape; automatic context is unavailable.")
            seen.add(name)
            count += math.prod(shape)
    if not count:
        raise UserError("No tensor metadata is available for automatic context.")
    return count


def transformer_estimate(model, window, layers, gpu):
    config = json.loads((Path(model["path"]) / "config.json").read_text(encoding="utf-8"))
    heads = int(config.get("num_attention_heads", 0))
    kv_heads = int(config.get("num_key_value_heads", heads))
    hidden = int(config.get("hidden_size", 0))
    intermediate = int(config.get("intermediate_size", 0))
    vocab = int(config.get("vocab_size", 0))
    head_dim = int(config.get("head_dim", hidden // max(1, heads)))
    if not all((layers, heads, kv_heads, head_dim, hidden, intermediate, vocab)):
        raise UserError("Model dimensions are insufficient for automatic sizing. Choose manual context.")
    size = 2 if gpu else 4
    weights = parameter_count(model["path"]) * size
    kv = 2 * layers * kv_heads * head_dim * size * window
    # Conservative dense-attention fallback, float32 scores/logits, and live
    # projection/MLP tensors. Efficient SDPA usually needs much less memory.
    # Allocator/driver overhead is covered by the separately visible reserve;
    # this is an admission estimate, not a bound on every possible kernel.
    efficient = gpu and config.get("model_type") in {"qwen2", "qwen3"}
    attention_scores = 0 if efficient else 4 * heads * window**2
    logits = 4 * vocab * (1 if efficient else window)
    transient = (
        attention_scores + logits + size * window * (8 * max(hidden, heads * head_dim) + 4 * intermediate)
    )
    return {"CUDA0" if gpu else "Host": {"weights": weights, "context": kv, "compute": transient}}


def attention_policy(model, gpu_layers):
    config = json.loads((Path(model["path"]) / "config.json").read_text(encoding="utf-8"))
    return (
        "efficient-sdpa"
        if gpu_layers and config.get("model_type") in {"qwen2", "qwen3"}
        else "dense-fallback"
    )
