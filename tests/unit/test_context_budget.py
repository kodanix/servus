import copy
import json

import pytest

from servus.core.config import UserError
from servus.core.context_budget import largest_fit, within_budgets
from servus.infrastructure.llama_cpp.estimator import MIB, parse_estimate
from servus.modules.chat.context import prepare_context
from servus.modules.chat.memory import plan_context
from servus.modules.providers.context import ProviderTokenizer


@pytest.mark.parametrize("limit", [0, 255, 256, 4097, 32768, 2000000])
def test_search_is_maximal_and_never_exceeds_cap(limit):
    for boundary in [0, 1024, 2303, 8096, limit + 1000]:
        calls = []

        def fits(value, calls=calls, boundary=boundary):
            calls.append(value)
            return value <= boundary

        chosen = largest_fit(limit, fits)
        assert chosen == min(limit, boundary) // 256 * 256
        assert all(0 < value <= limit for value in calls)
        assert len(calls) <= (limit // 256).bit_length()


def test_every_device_must_fit_and_be_measured():
    assert within_budgets({"Host": 100, "CUDA0": 99}, {"Host": 100, "CUDA0": 100})
    assert not within_budgets({"Host": 101}, {"Host": 100})
    assert not within_budgets({"CUDA1": 1}, {"CUDA0": 100})


def test_native_parser_accounts_for_rounding_and_rejects_unknown_devices():
    assert parse_estimate("CUDA0 10 20 30\nHost 0 0 0")["CUDA0"]["context"] == 21 * MIB
    for invalid in ["", "CUDA0 -1 20 30", "Metal0 1 2 3", "Host 1 2 3\nCPU 1 2 3"]:
        with pytest.raises(UserError):
            parse_estimate(invalid)


def test_automatic_plan_obeys_model_user_and_device_limits(tmp_path):
    (tmp_path / "config.json").write_text(
        json.dumps({"max_position_embeddings": 32768, "num_hidden_layers": 16})
    )
    model = {"path": str(tmp_path)}
    budget = ({"Host": 1000, "CUDA0": 10000}, {}, {})

    def projection(window, _):
        return {"CUDA0": {"weights": 1800, "context": window, "compute": 100}}

    plan = plan_context(model, {"context_limit": 9000}, tmp_path, budget_sample=budget, projector=projection)
    assert plan["context_window"] == 7936
    assert plan["model_limit"] == 32768
    assert sum(plan["estimated_bytes"]["CUDA0"].values()) <= 10000
    with pytest.raises(UserError, match="declares"):
        plan_context(model, {"context_mode": "manual", "context_window": 32769}, tmp_path)


def test_compaction_off_preserves_input_and_stops_before_shortening():
    snapshot = {
        "system_prompt": "Instructions",
        "turns": [
            [{"role": "user", "content": "x" * 6000}, {"role": "assistant", "content": "Older answer"}]
        ],
        "sources": [],
        "content": "Current request",
        "auto_compact": False,
    }
    original = copy.deepcopy(snapshot)
    with pytest.raises(UserError, match="Nothing was trimmed"):
        prepare_context(ProviderTokenizer(), snapshot, 4096, 512)
    assert snapshot == original
    snapshot["auto_compact"] = True
    fitted, usage = prepare_context(ProviderTokenizer(), snapshot, 4096, 512)
    assert usage["omitted_turns"] == 1
    assert fitted["messages"][-1]["content"] == "Current request"


def test_provider_capacity_ignores_local_hardware():
    model = {"execution": "provider", "context_window": 131072}
    plan = plan_context(model, {"context_limit": 32768}, None)
    assert plan["context_window"] == 32768 and plan["method"] == "provider-declared"


def test_balanced_gguf_uses_ram_for_context_and_honors_explicit_placement(monkeypatch, tmp_path):
    monkeypatch.setattr("servus.modules.chat.memory.model_limits", lambda m: (131072, 6))
    model = {"path": "fixture", "backend": "llama.cpp"}
    budget = ({"Host": 50_000, "CUDA0": 90_000}, {}, {})

    def projection(window, layers):
        return {
            "Host": {"weights": (6 - layers) * 10_000},
            "CUDA0": {"weights": layers * 10_000, "context": window},
        }

    def plan(**options):
        return plan_context(model, options, tmp_path, budget_sample=budget, projector=projection)

    # Automatic sizing leaves memory for other programs; a chosen limit goes further.
    assert plan()["context_window"] == 32768 and plan()["gpu_layers"] == 5
    balanced = plan(context_limit=65536)
    assert balanced["context_window"] == 65536 and balanced["gpu_layers"] == 2
    assert balanced["target_met"]
    speed = plan(context_preference="speed")
    assert speed["context_window"] == 29952 and speed["gpu_layers"] == 6
    capped = plan(context_limit=32768)
    assert capped["context_window"] == 32768 and capped["gpu_layers"] == 5
    assert plan(context_target=16384)["gpu_layers"] == 6
    model["runtime_config"] = {"gpu_layers": 6}
    assert plan()["context_window"] == speed["context_window"]


def test_automatic_context_on_the_processor_stays_small(monkeypatch, tmp_path):
    monkeypatch.setattr("servus.modules.chat.memory.model_limits", lambda m: (131072, 6))
    model = {"path": "fixture", "backend": "llama.cpp"}
    budget = ({"Host": 10**9}, {}, {})

    def plan(**options):
        return plan_context(
            model, options, tmp_path, budget_sample=budget, projector=lambda c, n: {"Host": {"c": c}}
        )

    assert plan()["context_window"] == 16384
    assert plan(context_limit=100_096)["context_window"] == 100_096


def test_balanced_fallback_keeps_verified_fit_when_ram_cannot_meet_target(monkeypatch, tmp_path):
    monkeypatch.setattr("servus.modules.chat.memory.model_limits", lambda m: (65536, 4))
    budget = ({"Host": 1, "CUDA0": 60_000}, {}, {})
    plan = plan_context(
        {"backend": "llama.cpp", "path": "fixture"},
        {},
        tmp_path,
        budget_sample=budget,
        projector=lambda c, n: {
            "Host": {"weights": (4 - n) * 1000},
            "CUDA0": {"weights": n * 10000, "context": c},
        },
    )
    assert plan["gpu_layers"] == 4 and plan["context_window"] == 19968
    assert not plan["target_met"]
