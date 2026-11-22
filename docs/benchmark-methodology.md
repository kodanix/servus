# Servus compute benchmark v1

[All guides](README.md) · [Home](../README.md)

Servus uses measured time, not points for recognizing a GPU or counting memory.
The optional test is in **Insights → Hardware → PC benchmark**. An untested PC
has no score; absence of a result is not zero. Scores have no configured upper
limit.

## What runs

The isolated model worker temporarily unloads models and measures CPU, then CUDA
if the installed PyTorch runtime supports it. Both devices use the same FP32
workloads. TF32 is disabled and float32 matmul precision is `highest`.

| Workload | Fixed work                          | Reported rate                           |
| -------- | ----------------------------------- | --------------------------------------- |
| Matrix   | 1,024 × 1,024 dense matrix product  | GFLOP/s, counting 2 × 1,024³ operations |
| Vector   | 4,096 × 4,096 matrix times a vector | GFLOP/s, counting 2 × 4,096² operations |
| Copy     | Copy 64 MiB within device memory    | GB/s, counting both reads and writes    |

Tensors are allocated before timing, with a fixed seed. CPU threading uses
detected physical cores. PyTorch's `Timer.blocked_autorange(min_run_time=0.15)`
warms up and synchronizes accelerator work, chooses a timing block, and repeats
measurements. Servus performs five independent timing rounds per workload and
uses their median. The raw five medians, observed spread, rates, precision,
thread count, hardware fingerprint and PyTorch/CUDA versions are saved.
Variation above 25% produces a rerun suggestion. Non-finite results or a failed
copy do not receive a score.

The benchmark runs in the compute queue, supports cancellation, and unloads the
worker afterward. The web interface and download queue stay available. No model
weights are downloaded. Keep heavy background applications idle for more
repeatable measurements.

## Uncapped index

For each device:

`score = 1,000 × exp(mean(log(0.010 / median_seconds)))`

The mean covers the three fixed workloads with equal weight. The 10 ms reference
is a documented scaling convention, not a measured reference PC. A device taking
10 ms for every workload scores 1,000. Halving all three times doubles the
score. There is no 100-point ceiling. CPU and CUDA scores are displayed
separately; the headline is the faster device's complete suite, never a mixture
of fastest individual subtests.

The suite identifier is `servus-compute-v1`. Changes to shapes, precision,
weights, reference constants or timing method require a new suite identifier.
History only plots matching suite/hardware fingerprints. Exported records retain
software versions because runtime and driver changes can affect results even on
the same hardware.

## What it does and does not predict

This is Servus's compute microbenchmark, **not an AnTuTu, SPEC, or overall PC
score**. Small fixed matrices may favor particular caches and kernels.
Memory-copy numbers can include cache effects; they are not a claim about DRAM
or PCIe bandwidth. It does not test graphics rendering, storage, mobile-device
workloads, all GPUs, or end-to-end image generation. CPU/CUDA use the same
operations but different optimized software implementations. It currently has no
MPS/ROCm-specific test target.

Use the separate **Model benchmark** for a selected model's actual load time,
first-token latency, tokens/s and peak memory. Memory-fit recommendations remain
explicit capacity estimates based on download size, headroom and model family. A
high compute index cannot make oversized weights fit in memory. Hardware
warnings remain off by default.

## Research and rationale

- [PyTorch benchmark recipe](https://docs.pytorch.org/tutorials/recipes/recipes/benchmark.html):
  warmup, accelerator synchronization, thread control and robust repeated
  timing.
- [PyTorch Timer reference](https://docs.pytorch.org/docs/main/utils/benchmark.html):
  blocked autorange and measurement distributions.
- [SPEC CPU 2017 overview](https://www.spec.org/cpu2017/Docs/overview.html):
  reference-time ratios and geometric means motivate the aggregation method.
  Servus uses different workloads and its own explicit reference convention; the
  resulting numbers are not comparable to SPEC scores.

Implementation: `src/servus/modules/insights/benchmark.py`,
`src/servus/runtime/worker.py`, and
`frontend/src/features/insights/HardwareBenchmark.tsx`. Tests cover scale
invariance, scores far above 100, missing/invalid timings, durable records and
hardware matching.
