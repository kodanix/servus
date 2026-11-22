import os
import subprocess


def gpu_process_memory(pids):
    """Driver-reported compute allocation only; WDDM commonly returns N/A."""
    try:
        output = subprocess.check_output(
            [
                "nvidia-smi",
                "--id=0",
                "--query-compute-apps=pid,used_gpu_memory",
                "--format=csv,noheader,nounits",
            ],
            text=True,
            timeout=3,
            creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
        )
        total = 0
        for line in output.strip().splitlines():
            pid, memory = line.split(",", 1)
            if int(pid.strip()) in pids:
                total += int(float(memory.strip()) * 1024**2)
        # An empty compute-process table cannot establish graphics allocations.
        return total if total else None
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


def device_info():
    try:
        output = subprocess.check_output(
            ["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
            text=True,
            timeout=5,
            creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
        )
        name, memory = output.strip().splitlines()[0].rsplit(",", 1)
        return name.strip(), round(float(memory) / 1024, 1)
    except (OSError, subprocess.SubprocessError, ValueError):
        return "CPU", None


def gpu_info():
    try:
        result = subprocess.check_output(
            [
                "nvidia-smi",
                "--query-gpu=name,memory.total,memory.used,utilization.gpu",
                "--format=csv,noheader,nounits",
            ],
            text=True,
            timeout=3,
            creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
        )
        name, total, used, utilization = result.strip().splitlines()[0].split(",")
        return {
            "name": name.strip(),
            "total_bytes": int(float(total) * 1024**2),
            "used_bytes": int(float(used) * 1024**2),
            "percent": float(utilization),
            "backend": "nvidia",
        }
    except (OSError, ValueError, subprocess.SubprocessError):
        return {
            "name": "CPU / no supported NVIDIA GPU detected",
            "total_bytes": 0,
            "used_bytes": 0,
            "percent": None,
            "backend": "cpu",
        }
