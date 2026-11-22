from types import SimpleNamespace

import pytest

from servus.core.config import UserError
from servus.runtime.engines.attention import BACKEND, attention_options, memory_attention, qwen_sdpa

torch = pytest.importorskip("torch")


def test_automatic_memory_policy_disables_math_and_restores_backend_flags():
    before = torch.backends.cuda.math_sdp_enabled()
    with memory_attention({"attention_policy": "efficient-sdpa"}):
        assert not torch.backends.cuda.math_sdp_enabled()
        assert torch.backends.cuda.mem_efficient_sdp_enabled()
    assert torch.backends.cuda.math_sdp_enabled() == before
    with pytest.raises(UserError, match="efficient-attention"):
        with memory_attention({"attention_policy": "efficient-sdpa"}):
            raise RuntimeError("No available kernel.")
    assert torch.backends.cuda.math_sdp_enabled() == before


@pytest.mark.parametrize("masked", [False, True])
@pytest.mark.parametrize("query_length", [1, 8])
def test_attention_fallback_matches_grouped_attention(masked, query_length):
    from transformers.integrations.sdpa_attention import sdpa_attention_forward

    torch.manual_seed(7)
    module = SimpleNamespace(num_key_value_groups=2, is_causal=True)
    query = torch.randn(1, 4, query_length, 8)
    key, value = torch.randn(2, 1, 2, 8, 8).unbind(0)
    mask = None
    if masked:
        mask = torch.zeros(1, 1, query_length, 8)
        mask[..., -2:] = float("-inf")
    expected, _ = sdpa_attention_forward(module, query, key, value, mask)
    actual, weights = qwen_sdpa(module, query, key, value, mask)
    torch.testing.assert_close(actual, expected)
    assert weights is None


def test_fallback_only_selects_affected_runtime_and_keeps_sdpa_masks(monkeypatch):
    from transformers import AttentionMaskInterface
    from transformers.masking_utils import sdpa_mask

    monkeypatch.setattr(torch.cuda, "is_available", lambda: False)
    assert attention_options("qwen3") == {}
    monkeypatch.setattr(torch.cuda, "is_available", lambda: True)
    monkeypatch.setattr(torch.backends.cuda, "is_flash_attention_available", lambda: True)
    assert attention_options("qwen3") == {}
    monkeypatch.setattr(torch.backends.cuda, "is_flash_attention_available", lambda: False)
    assert attention_options("gpt2") == {}
    assert attention_options("qwen3") == {"attn_implementation": BACKEND}
    assert AttentionMaskInterface()[BACKEND] is sdpa_mask


def test_qwen_fallback_preserves_causality_and_padding(monkeypatch):
    from transformers import Qwen3Config, Qwen3ForCausalLM

    monkeypatch.setattr(torch.cuda, "is_available", lambda: True)
    monkeypatch.setattr(torch.backends.cuda, "is_flash_attention_available", lambda: False)
    attention_options("qwen3")
    torch.manual_seed(11)
    config = Qwen3Config(
        vocab_size=32,
        hidden_size=32,
        intermediate_size=64,
        num_hidden_layers=1,
        num_attention_heads=4,
        num_key_value_heads=2,
        head_dim=8,
        max_position_embeddings=128,
    )
    model = Qwen3ForCausalLM(config).eval()
    tokens = torch.tensor([[0, 2, 3, 4]])
    mask = torch.tensor([[0, 1, 1, 1]])
    with torch.inference_mode():
        expected = model(tokens, attention_mask=mask).logits
        model.set_attn_implementation(BACKEND)
        actual = model(tokens, attention_mask=mask).logits
        changed = model(torch.tensor([[0, 2, 3, 9]]), attention_mask=mask).logits
    torch.testing.assert_close(actual[:, 1:], expected[:, 1:])
    torch.testing.assert_close(changed[:, 1:3], actual[:, 1:3])
