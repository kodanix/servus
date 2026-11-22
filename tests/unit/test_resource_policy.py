import sys
from types import SimpleNamespace

import pytest

from servus.core.model_execution import residency_key
from servus.core.resource_policy import ResourcePolicy
from servus.modules.chat import memory
from servus.runtime.resources import configure_torch


@pytest.mark.parametrize("cores", [1, 2, 4, 24, 128])
def test_thread_targets_are_ordered_and_leave_a_usable_worker(cores):
    threads = [ResourcePolicy(level).threads(cores) for level in ("low", "moderate", "high")]
    assert threads == sorted(threads)
    assert all(1 <= value <= cores for value in threads)


def test_memory_targets_respect_each_device_and_other_applications(monkeypatch):
    mib = 1024**2
    monkeypatch.setattr(
        memory.psutil, "virtual_memory", lambda: SimpleNamespace(total=32000 * mib, available=30000 * mib)
    )
    monkeypatch.setattr(
        memory,
        "cuda_memory",
        lambda: {"CUDA0": (16000 * mib, 15000 * mib), "CUDA1": (8000 * mib, 1200 * mib)},
    )
    budgets = [
        memory.hardware_budget(1024, policy=ResourcePolicy(level))[0] for level in ("low", "moderate", "high")
    ]
    assert [budget["Host"] // mib for budget in budgets] == [12800, 20800, 26800]
    assert [budget["CUDA0"] // mib for budget in budgets] == [6400, 10400, 13400]
    assert all(budget["CUDA1"] == 176 * mib for budget in budgets)
    assert ResourcePolicy("high").memory_bytes(1000, 10, 20) == 0


def test_profile_change_invalidates_residency_without_changing_chat_settings():
    options = {"context_mode": "auto", "context_target": 65536}
    model = {"id": "model", "runtime_config": {"threads": 2}}
    assert residency_key(model, options, "low") != residency_key(model, options, "high")
    assert options == {"context_mode": "auto", "context_target": 65536}
    assert model["runtime_config"]["threads"] == 2


def test_tensor_runtime_applies_cpu_and_each_cuda_allocator_target(monkeypatch):
    calls = []
    torch = SimpleNamespace(
        set_num_threads=lambda count: calls.append(("cpu", count)),
        cuda=SimpleNamespace(
            is_available=lambda: True,
            device_count=lambda: 2,
            set_per_process_memory_fraction=lambda value, device: calls.append((device, value)),
        ),
    )
    monkeypatch.setitem(sys.modules, "torch", torch)
    monkeypatch.setattr("servus.runtime.resources.os.cpu_count", lambda: 20)
    configure_torch(ResourcePolicy("moderate"))
    assert calls == [("cpu", 13), (0, 0.65), (1, 0.65)]
