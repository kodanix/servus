"""Shared model-memory policy for previews and local inference admission."""

import json
import math
import os
import platform
import time
from pathlib import Path

import psutil

from servus.core.config import UserError
from servus.core.context_budget import largest_fit, within_budgets
from servus.core.model_execution import MAX_MODEL_CONTEXT
from servus.infrastructure.desktop.memory import cuda_memory
from servus.infrastructure.llama_cpp.estimator import MIB, estimate
from servus.modules.models.gguf import metadata
from servus.modules.models.tensor_memory import attention_policy, transformer_estimate

MAX_CONTEXT = MAX_MODEL_CONTEXT
# The whole window is reserved up front. Without these limits a small model would take every
# free gigabyte for text that is never written, and slow down everything else on the computer.
COMFORTABLE_CONTEXT = {"processor": 16384, "graphics": 32768}


def model_limits(model):
    if model.get("execution") == "provider":
        return int(model["context_window"]), 0
    path = Path(model["path"])
    if model.get("backend") == "llama.cpp":
        header = metadata(path)
        try:
            family = header["general.architecture"]
            blocks = int(header.get(family + ".block_count", 0))
            limit = int(header[family + ".context_length"])
            if not 0 <= blocks <= 1000 or limit < 1024:
                raise ValueError("Unsupported allocation dimensions")
            return limit, blocks + 1 if blocks else 0
        except (KeyError, ValueError, TypeError) as exc:
            raise UserError("This GGUF does not declare supported context/layer dimensions.") from exc
    try:
        config = json.loads((path / "config.json").read_text(encoding="utf-8"))
        return int(config["max_position_embeddings"]), int(config.get("num_hidden_layers", 0))
    except (OSError, ValueError, TypeError, KeyError) as exc:
        raise UserError("Cannot read this model's context limit. Check its configuration.") from exc


def hardware_budget(reserve_mb=1024, *, policy=None):
    from servus.core.resource_policy import ResourcePolicy

    policy = policy or ResourcePolicy()
    ram, devices = psutil.virtual_memory(), cuda_memory()
    if devices is None:
        raise UserError("Custom CUDA device ordering requires manual context settings.")
    raw = {"Host": ram.available}
    totals = {"Host": ram.total}
    reserve = {"Host": max(reserve_mb * MIB, math.ceil(ram.total / 10))}
    for device, (total, free) in devices.items():
        raw[device] = free
        totals[device] = total
        reserve[device] = max(reserve_mb * MIB, math.ceil(total / 10))
    return {k: policy.memory_bytes(totals[k], v, reserve[k]) for k, v in raw.items()}, raw, reserve


def plan_context(model, options, data_dir, *, budget_sample=None, projector=None, policy=None):
    from servus.core.resource_policy import ResourcePolicy

    policy = policy or ResourcePolicy()
    limit, layers = model_limits(model)
    ceiling = min(limit, MAX_CONTEXT, options.get("context_limit") or limit)
    mode = options.get("context_mode", "auto")
    if model.get("execution") == "provider":
        value = ceiling if mode == "auto" else options["context_window"]
        if value > limit:
            raise UserError(f"This API model supports at most {limit:,} context tokens.")
        return {
            "context_window": value,
            "model_limit": limit,
            "method": "provider-declared",
            "status": "declared",
        }
    if mode == "manual":
        value = options["context_window"]
        if value > limit:
            raise UserError(f"This model declares at most {limit:,} context tokens.")
        return {
            "context_window": value,
            "model_limit": limit,
            "method": "manual",
            "status": "manual",
            "resource_level": policy.level,
            "memory_percent": policy.percent,
            "gpu_layers": model.get("runtime_config", {}).get("gpu_layers", -1),
        }
    budgets, available, reserve = budget_sample or hardware_budget(
        options.get("memory_reserve_mb", 1024), policy=policy
    )
    is_gguf = model.get("backend") == "llama.cpp"
    if (
        is_gguf
        and platform.system() == "Linux"
        and not os.environ.get("SERVUS_LLAMA_SERVER")
        and projector is None
    ):
        # The pinned Linux distribution is CPU-only, even on machines with NVIDIA drivers.
        budgets = {key: value for key, value in budgets.items() if key == "Host"}
    if is_gguf and not layers:
        raise UserError("Missing GGUF layer metadata. Choose manual context or import a complete model.")
    requested_layers = model.get("runtime_config", {}).get("gpu_layers", -1)
    gpu_layers = min(layers, requested_layers) if requested_layers >= 0 else layers
    if "CUDA0" not in budgets:
        gpu_layers = 0
    samples = {}
    deadline = time.monotonic() + 30

    def measured(window, offload):
        key = (window, offload)
        if key not in samples:
            if time.monotonic() >= deadline:
                raise UserError(
                    "Automatic memory estimation took too long. Choose fewer GPU layers or manual context, then retry."
                )
            if projector:
                rows = projector(window, offload)
            elif is_gguf:
                rows = estimate(data_dir, model["path"], window, offload)
            else:
                rows = transformer_estimate(model, window, layers, bool(offload))
            samples[key] = rows
        return samples[key]

    def fits(window, offload):
        rows = measured(window, offload)
        return within_budgets({k: sum(v.values()) for k, v in rows.items()}, budgets)

    if is_gguf and requested_layers == -1 and not fits(1024, gpu_layers):
        # Offloading trades host RAM for VRAM: host feasibility is not monotone
        # in layer count. Scan placements, then binary-search context only.
        for candidate in range(gpu_layers - 1, -1, -1):
            if fits(1024, candidate):
                gpu_layers = candidate
                break
        else:
            raise UserError(
                "The model cannot fit the available memory with the selected reserve. Close other workloads or choose a smaller model."
            )
    elif not is_gguf and gpu_layers and not fits(1024, gpu_layers):
        gpu_layers = 0
    if is_gguf and not options.get("context_limit"):
        ceiling = min(ceiling, COMFORTABLE_CONTEXT["graphics" if gpu_layers else "processor"])
    chosen = largest_fit(ceiling, lambda c: fits(c, gpu_layers))
    if chosen < 1024 or not fits(chosen, gpu_layers):
        raise UserError(
            "Not enough available memory for this model's context. Close other workloads or choose a smaller model."
        )
    preferred = min(ceiling, options.get("context_target", 65536)) // 256 * 256
    preference = options.get("context_preference", "balanced")
    placement_note = "Kept the most GPU layers and maximized context at that placement."
    if is_gguf and requested_layers == -1 and preference == "balanced" and chosen < preferred:
        # Keep a verified baseline. Search placements without assuming host/GPU
        # feasibility is monotone. Prefer the most GPU layers meeting the target.
        placement_note = (
            "The preferred context did not fit a checked placement; kept the verified speed-first fit."
        )
        for candidate in range(gpu_layers - 1, -1, -1):
            if time.monotonic() >= deadline:
                placement_note = "Placement search reached its time budget; kept the verified speed-first fit. Try a lower context target."
                break
            if fits(preferred, candidate):
                gpu_layers = candidate
                # Avoid another unbounded placement/context search. Allocate
                # the verified target; speed-first may already exceed it.
                chosen = preferred
                placement_note = "Used some system RAM to reach the preferred context. CPU layers can reduce generation speed."
                break
    if not fits(chosen, gpu_layers):
        raise UserError("Available memory changed during context planning. Recheck memory and retry.")
    return {
        "context_window": chosen,
        "model_limit": limit,
        "gpu_layers": gpu_layers,
        "total_layers": layers,
        "context_preference": preference,
        "context_target": preferred,
        "target_met": chosen >= preferred,
        "placement_note": placement_note,
        "method": "llama.cpp-dry-allocation" if is_gguf else "tensor-shape-estimate",
        "attention_policy": "runtime" if is_gguf else attention_policy(model, gpu_layers),
        "status": "estimated",
        "resource_level": policy.level,
        "memory_percent": policy.percent,
        "available_bytes": available,
        "reserve_bytes": reserve,
        "budget_bytes": budgets,
        "estimated_bytes": measured(chosen, gpu_layers),
        "assumptions": "One sequence. Memory can change after sampling. Balanced GGUF sizing seeks the preferred context before maximizing GPU placement; speed-first keeps the most GPU layers. Neither is a measured speed or answer-quality guarantee.",
    }
