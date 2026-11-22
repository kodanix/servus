"""Keep Qwen SDPA memory-efficient on CUDA builds without Flash Attention."""

from contextlib import contextmanager

from servus.core.config import UserError

BACKEND = "servus_qwen_sdpa"


def generation_memory_options(plan):
    return {"logits_to_keep": 1} if (plan or {}).get("attention_policy") == "efficient-sdpa" else {}


@contextmanager
def memory_attention(plan):
    if (plan or {}).get("attention_policy") != "efficient-sdpa":
        yield
        return
    from torch.nn.attention import SDPBackend, sdpa_kernel

    # The automatic estimate excludes a quadratic score matrix. Do not silently
    # switch to the math kernel if fused attention cannot handle this request.
    try:
        with sdpa_kernel([SDPBackend.FLASH_ATTENTION, SDPBackend.EFFICIENT_ATTENTION]):
            yield
    except RuntimeError as exc:
        if "no available kernel" in str(exc).lower() or "no viable backend" in str(exc).lower():
            raise UserError(
                "Automatic context needs a compatible efficient-attention kernel. Choose a GGUF model or use a smaller manual context."
            ) from exc
        raise


def qwen_sdpa(module, query, key, value, attention_mask, **kwargs):
    from transformers.integrations.sdpa_attention import (
        repeat_kv,
        sdpa_attention_forward,
        use_gqa_in_sdpa,
    )

    # Transformers 4.57 enables native GQA for unmasked CUDA attention. Without
    # Flash, unequal head counts force PyTorch's quadratic-memory math kernel.
    # Expanding KV heads lets its efficient kernel handle the same calculation.
    # Masked attention already expands heads upstream; never expand them twice.
    if use_gqa_in_sdpa(attention_mask, key) and query.shape[1] != key.shape[1]:
        key = repeat_kv(key, module.num_key_value_groups)
        value = repeat_kv(value, module.num_key_value_groups)
    return sdpa_attention_forward(module, query, key, value, attention_mask, **kwargs)


def attention_options(family):
    import torch

    if (
        family not in {"qwen2", "qwen3"}
        or not torch.cuda.is_available()
        or torch.backends.cuda.is_flash_attention_available()
    ):
        return {}
    from transformers import AttentionInterface, AttentionMaskInterface
    from transformers.masking_utils import sdpa_mask

    AttentionInterface.register(BACKEND, qwen_sdpa)
    # Retain standard causal, padding and cached-decoding mask semantics.
    AttentionMaskInterface.register(BACKEND, sdpa_mask)
    return {"attn_implementation": BACKEND}
