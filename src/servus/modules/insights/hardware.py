import platform
import shutil
import threading
import time

import psutil

from servus.core.config import UserError
from servus.infrastructure.desktop.hardware import gpu_info
from servus.infrastructure.desktop.resources import ProcessResources
from servus.modules.insights.benchmark import SUITE, fingerprint

GIB = 1024**3
STARTERS = [
    {
        "repo": "Qwen/Qwen3-0.6B",
        "revision": "c1899de289a04d12100db370d81485cdf75e47ca",
        "size_gb": 1.2,
        "context": 2048,
    },
    {
        "repo": "Qwen/Qwen3-1.7B",
        "revision": "70d244cc86ccca08cf5af4e1e306ecf908b1ad5e",
        "size_gb": 3.5,
        "context": 4096,
    },
    {
        "repo": "Qwen/Qwen3-4B",
        "revision": "1cfa9a7208912126459214e8b04321603b3df60c",
        "size_gb": 8.1,
        "context": 4096,
    },
]


def guidance(ram, vram, cores):
    """Capacity estimate, not a measured benchmark or an architecture guarantee."""
    index = 2 if vram >= 12 and ram >= 16 else 1 if (vram >= 6 and ram >= 12) or ram >= 24 else 0
    starter = {**STARTERS[index], "license": "Apache-2.0"}
    starter["source"] = f"https://huggingface.co/{starter['repo']}/tree/{starter['revision']}"
    return {
        "score": None,
        "parts": {},
        "score_label": "Servus compute index",
        "method": "Measured, uncapped score. Run the PC benchmark to measure fixed FP32 matrix, vector and memory-copy workloads. Memory capacity is shown separately.",
        "starter": starter,
        "profiles": [
            {
                "name": "Text",
                "fit": "Comfortable starting point" if ram >= 8 else "Limited memory",
                "settings": f"{starter['repo'].split('/')[-1]} · {starter['context']:,} context tokens · 512 reply tokens",
                "note": "Smaller models use less memory but may be less reliable at tool decisions. CPU inference is slower.",
            },
            {
                "name": "SD 1.x images",
                "fit": "Recommended" if vram >= 6 else "CPU / limited GPU memory",
                "settings": "512 × 512 · one image at a time · balanced preset",
                "note": "Start small; exact memory depends on the checkpoint and adapters.",
            },
            {
                "name": "SDXL images",
                "fit": "Recommended" if vram >= 12 else "Memory may be tight",
                "settings": "1024 × 1024 · one image at a time"
                if vram >= 12
                else "Prefer SD 1.x first; monitor free memory",
                "note": "The app uses its family presets. Large models and LoRAs need additional memory.",
            },
            {
                "name": "LoRA training",
                "fit": "Available starting point" if vram >= 12 else "Limited / CUDA required",
                "settings": "512 px · batch 1 · rank 4 · gradient checkpointing",
                "note": "SD/SDXL only. Longer runs increase time; larger resolution/rank increase memory.",
            },
        ],
    }


class Hardware:
    def __init__(self, store):
        self.store = store
        self.cached = None
        self.cached_at = 0
        self.sample_lock = threading.Lock()
        self.sample_cache = None
        self.sampled_at = 0
        self.processes = ProcessResources(desktop=store.settings.desktop)
        try:
            store.get("settings", "hardware")
        except UserError:
            store.put("settings", {"id": "hardware", "warnings_enabled": False})

    def sample(self):
        with self.sample_lock:
            if self.sample_cache is None or time.monotonic() - self.sampled_at >= 1:
                self.sample_cache = self._sample()
                self.sampled_at = time.monotonic()
            return self.sample_cache

    def _sample(self):
        # A timed interval also works when requests arrive on different pool threads.
        cpu = psutil.cpu_percent(interval=0.1)
        memory = psutil.virtual_memory()
        disk = shutil.disk_usage(self.store.settings.data_dir)
        # GPU metrics are sampled at most once per three seconds; no tensor runtime import.
        if time.monotonic() - self.cached_at > 3 or self.cached is None:
            self.cached, self.cached_at = gpu_info(), time.monotonic()
        return {
            "timestamp": time.time(),
            "cpu_percent": cpu,
            "ram_total": memory.total,
            "ram_used": memory.used,
            "ram_available": memory.available,
            "process_ram": psutil.Process().memory_info().rss,
            "disk_total": disk.total,
            "disk_free": disk.free,
            "gpu": self.cached,
            "app": self.processes.sample(),
        }

    def profile(self):
        sample = self.sample()
        cores = psutil.cpu_count(logical=False) or 1
        profile = {
            **sample,
            "cpu_name": platform.processor() or platform.machine(),
            "cores": cores,
            "threads": psutil.cpu_count() or 1,
            "platform": platform.system(),
            **guidance(sample["ram_total"] / GIB, sample["gpu"]["total_bytes"] / GIB, cores),
            "warnings_enabled": self.store.get("settings", "hardware")["warnings_enabled"],
        }
        identity = fingerprint(profile)
        results = sorted(
            (
                r
                for r in self.store.list("hardware_benchmark")
                if r.get("suite") == SUITE and r.get("fingerprint") == identity
            ),
            key=lambda r: r["created_at"],
            reverse=True,
        )
        latest = results[0] if results else None
        profile.update(
            benchmark=latest,
            score=latest["score"] if latest else None,
            parts={r["device"].upper(): r["score"] for r in latest["devices"]} if latest else {},
        )
        return profile

    def warnings(self, model, kind):
        if not self.store.get("settings", "hardware")["warnings_enabled"]:
            return []
        profile = self.profile()
        vram = profile["gpu"]["total_bytes"] / GIB
        size = model.get("size_bytes", 0) / GIB
        result = []
        if kind == "text" and size and size * 1.5 > (vram or profile["ram_available"] / GIB):
            result.append(
                "Model weights plus context may exceed available memory. Try the recommended starter or a shorter context."
            )
        if kind == "image" and vram < {"sd": 6, "sdxl": 12, "flux": 20}.get(model.get("family"), 8):
            result.append(
                "This image family may be tight on GPU memory. Start with one image and consider a smaller model."
            )
        if not vram:
            result.append("CPU inference can be slow. Start with a small model and short responses.")
        return result

    def configure(self, warnings_enabled):
        return self.store.put("settings", {"id": "hardware", "warnings_enabled": warnings_enabled})
