"""Device identities for model admission, independently of the Insights display."""

import os
import subprocess


def cuda_memory():
    try:
        output = subprocess.check_output(
            ["nvidia-smi", "--query-gpu=memory.total,memory.used", "--format=csv,noheader,nounits"],
            text=True,
            timeout=3,
            creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
        )
        devices = [
            tuple(int(float(value.strip()) * 1024**2) for value in row.split(","))
            for row in output.splitlines()
        ]
        # CUDA remapping by UUID/custom ordering cannot safely be inferred from
        # nvidia-smi's order. Leave those machines on explicit manual settings.
        if any(os.environ.get(key) for key in ("CUDA_VISIBLE_DEVICES", "CUDA_DEVICE_ORDER")):
            return None
        return {f"CUDA{i}": (total, max(0, total - used)) for i, (total, used) in enumerate(devices)}
    except (OSError, ValueError, subprocess.SubprocessError):
        return {}
