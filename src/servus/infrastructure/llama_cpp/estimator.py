"""Read llama.cpp's architecture-aware dry allocation estimates, never shell output."""

import os
import re
import subprocess
import threading
from functools import lru_cache
from pathlib import Path

from servus.core.config import UserError
from servus.infrastructure.llama_cpp.installation import runtime_path

MIB = 1024**2
_estimation_lock = threading.RLock()


def parse_estimate(output):
    rows = {}
    for line in output.splitlines():
        match = re.fullmatch(r"(Host|CPU|CUDA\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*", line)
        if not match:
            raise UserError(
                "The memory estimator returned an unsupported device or output format. Use manual context settings."
            )
        device = "Host" if match[1] == "CPU" else match[1]
        if device in rows:
            raise UserError("Duplicate device in the memory estimate.")
        rows[device] = {
            key: (int(value) + 1) * MIB
            for key, value in zip(("weights", "context", "compute"), match.groups()[1:], strict=True)
        }
    if not rows:
        raise UserError("No memory estimate is available. Use manual context settings.")
    return rows


def estimate(data_dir, model_path, context_window, gpu_layers):
    server = runtime_path(data_dir)
    executable = server.with_name("llama-fit-params.exe" if os.name == "nt" else "llama-fit-params")
    if not executable.is_file():
        raise UserError(
            "Automatic GGUF sizing needs llama-fit-params beside the installed llama-server. Reinstall the managed runtime or choose manual context."
        )
    model_path = Path(model_path).resolve()
    # Allocation shapes do not depend on current free memory. Reuse them, but
    # always sample free memory separately. Serialize duplicate preview requests.
    signature = (model_path.stat().st_size, model_path.stat().st_mtime_ns, executable.stat().st_mtime_ns)
    if not _estimation_lock.acquire(timeout=3):
        raise UserError("The memory estimator is busy. Recheck shortly or choose manual context.")
    try:
        return _estimate(str(executable), str(model_path), context_window, gpu_layers, signature)
    finally:
        _estimation_lock.release()


@lru_cache(maxsize=512)
def _estimate(executable, model_path, context_window, gpu_layers, signature):
    executable = Path(executable)
    args = [
        str(executable),
        "--model",
        str(model_path),
        "--ctx-size",
        str(context_window),
        "--n-gpu-layers",
        str(gpu_layers),
        "--parallel",
        "1",
        "--fit-print",
        "on",
    ]
    if gpu_layers == 0:
        args += ["--device", "none"]
    environment = {k: v for k, v in os.environ.items() if not k.startswith("LLAMA_")}
    try:
        result = subprocess.run(
            args,
            cwd=executable.parent,
            env=environment,
            capture_output=True,
            text=True,
            timeout=30,
            creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        raise UserError("Automatic memory estimation could not finish. Use manual context or retry.") from exc
    if result.returncode:
        raise UserError(
            "This runtime could not estimate the model's memory. Use manual context or a compatible runtime."
        )
    return parse_estimate(result.stdout.strip())
