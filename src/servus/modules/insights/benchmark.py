"""Versioned, uncapped compute index from measured work, never hardware-name points.

See docs/benchmark-methodology.md. Only the disposable inference process imports
torch. CPU/CUDA run the same FP32 workloads with TF32 disabled.
"""

import hashlib
import json
import math
import platform
import statistics

from servus.core.config import UserError
from servus.core.identity import now, uid

SUITE = "servus-compute-v1"
REFERENCE_SECONDS = 0.01
CASES = ("matrix", "vector", "copy")


def fingerprint(profile):
    value = {key: profile.get(key) for key in ("cpu_name", "cores", "threads", "ram_total", "platform")}
    value["gpu"] = {key: profile["gpu"].get(key) for key in ("name", "total_bytes", "backend")}
    return hashlib.sha256(json.dumps(value, sort_keys=True).encode()).hexdigest()[:24]


def score(samples):
    if set(samples) != set(CASES) or any(not math.isfinite(v) or v <= 0 for v in samples.values()):
        raise UserError("A complete set of valid timing samples is required.")
    return round(
        1000 * math.exp(statistics.mean(math.log(REFERENCE_SECONDS / v) for v in samples.values())), 2
    )


def measure(context):
    import psutil
    import torch
    from torch.utils.benchmark import Timer

    torch.manual_seed(37)
    torch.backends.cuda.matmul.allow_tf32 = False
    torch.backends.cudnn.allow_tf32 = False
    torch.set_float32_matmul_precision("highest")
    threads = psutil.cpu_count(logical=False) or 1
    targets = ["cpu"] + (["cuda"] if torch.cuda.is_available() else [])
    devices, warnings = [], []
    for device_index, device in enumerate(targets):
        context.check()
        # All allocations are bounded, outside timing, and identical across devices.
        matrix = torch.randn((1024, 1024), device=device, dtype=torch.float32)
        matrix_out = torch.empty_like(matrix)
        weights = torch.randn((4096, 4096), device=device, dtype=torch.float32)
        vector = torch.randn((4096,), device=device, dtype=torch.float32)
        vector_out = torch.empty_like(vector)
        copy_out = torch.empty_like(weights)
        cases = [
            ("matrix", "torch.mm(matrix, matrix, out=matrix_out)", 2 * 1024**3, "GFLOP/s"),
            ("vector", "torch.mv(weights, vector, out=vector_out)", 2 * 4096**2, "GFLOP/s"),
            ("copy", "copy_out.copy_(weights)", 2 * 4096**2 * 4, "GB/s"),
        ]
        scope = {
            "torch": torch,
            "matrix": matrix,
            "matrix_out": matrix_out,
            "weights": weights,
            "vector": vector,
            "vector_out": vector_out,
            "copy_out": copy_out,
        }
        measurements = []
        for case_index, (name, statement, work, unit) in enumerate(cases):
            medians, spreads = [], []
            for repeat in range(5):
                context.check()
                context.update(
                    100 * (device_index * 15 + case_index * 5 + repeat) / (15 * len(targets)),
                    f"Measuring {device.upper()} {name} · sample {repeat + 1}/5",
                )
                measurement = Timer(stmt=statement, globals=scope, num_threads=threads).blocked_autorange(
                    min_run_time=0.15
                )
                medians.append(measurement.median)
                spreads.append(measurement.iqr / measurement.median)
            seconds = statistics.median(medians)
            spread = (max(medians) - min(medians)) / seconds
            if spread > 0.25 or max(spreads) > 0.25:
                warnings.append(
                    f"{device.upper()} {name}: variable timings; rerun with other applications idle."
                )
            measurements.append(
                {
                    "name": name,
                    "median_seconds": seconds,
                    "samples_seconds": medians,
                    "spread_ratio": spread,
                    "rate": work / seconds / 1e9,
                    "unit": unit,
                }
            )
        # Detect broken kernels/results instead of assigning a score to a failed run.
        if (
            not torch.isfinite(matrix_out).all().item()
            or not torch.isfinite(vector_out).all().item()
            or not torch.equal(copy_out, weights)
        ):
            raise UserError("The benchmark returned invalid results. No score was saved.")
        devices.append(
            {
                "device": device,
                "name": torch.cuda.get_device_name(0) if device == "cuda" else platform.processor(),
                "dtype": "float32",
                "threads": threads,
                "cases": measurements,
                "score": score({m["name"]: m["median_seconds"] for m in measurements}),
            }
        )
        del scope, matrix, matrix_out, weights, vector, vector_out, copy_out
        if device == "cuda":
            torch.cuda.empty_cache()
    fastest = max(devices, key=lambda item: item["score"])
    return {
        "suite": SUITE,
        "score": fastest["score"],
        "device": fastest["device"],
        "devices": devices,
        "warnings": warnings,
        "torch_version": str(torch.__version__),
        "cuda_version": torch.version.cuda,
        "reference_seconds": REFERENCE_SECONDS,
        "precision": "FP32; TF32 off",
        "repeats": 5,
        "note": "Compute microbenchmark. Model latency and memory fit must be measured separately.",
    }


class HardwareBenchmarks:
    def __init__(self, store, jobs, runtime, hardware):
        self.store, self.jobs, self.runtime, self.hardware = store, jobs, runtime, hardware
        jobs.retry_handlers["hardware-benchmark"] = lambda payload, token: self.start()

    def start(self):
        with self.jobs.lock:
            active = [
                j
                for j in self.store.list("job")
                if j["kind"] == "hardware-benchmark" and j["status"] in {"queued", "running"}
            ]
            if active:
                return active[0]

            def work(context):
                profile = self.hardware.profile()
                self.runtime.unload()
                try:
                    result = self.runtime.call("hardware-benchmark", (), context)
                finally:
                    self.runtime.unload(force=True)
                context.check()
                record = {
                    **result,
                    "id": uid(),
                    "created_at": now(),
                    "fingerprint": fingerprint(profile),
                    "hardware": {
                        key: profile[key]
                        for key in ("cpu_name", "cores", "threads", "ram_total", "gpu", "platform")
                    },
                }
                self.store.persist(
                    "hardware_benchmark",
                    record,
                    self.store.settings.data_dir / "benchmarks" / f"hardware-{record['id']}.json",
                )
                return {"hardware_benchmark_id": record["id"]}

            return self.jobs.submit("hardware-benchmark", "Measuring this PC", work, payload={"suite": SUITE})
