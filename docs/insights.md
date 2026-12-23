# Performance: usage, storage and speed

[All guides](README.md) · [Home](../README.md)

Open **More → Performance**. Everything is computed on your computer. **Now**
shows how busy the computer is and what you made, **Storage** what fills your
disk, **Speed test** how fast a model answers here, and **History** what Servus
did.

The two rings at the bottom of the menu are always there. **Servus** is what the app
itself uses, **This computer** is everything together. Each ring shows the part that
is fullest (processor, working memory or graphics card); point at it to see which.
It turns yellow from 75% and red from 90%. Press a ring to open this page.

## Now

The page shows stored image/chat counts, recorded input/output tokens, jobs
by status, image dimensions, activity over the last 30 UTC dates and activity by
model. Storage charts show category totals and changes between scans with the
same scope. Point controls on line charts work with the mouse and keyboard.

These are statistics from the current catalogue, including archives. Deleted
records no longer contribute to usage totals. Older replies without token
metadata are excluded from token totals; coverage is displayed rather than
estimated. Assistant decision tokens are not yet separately recorded. Image
generation seconds exclude model loading. No cost or energy measurements are
invented.

## Storage

**Scan storage** inspects real files without loading models or deleting
anything. Each registered image/text model has a row with its path, measured
file size, allocation on disk and file count. Generated images have individual
rows with their dimensions and project. Datasets, training outputs, chats,
workflows, extensions, remaining project files and app data are included.

Search by name/path/project, filter a category, sort by size or name, **Copy
path**, or press **Open folder**. The page contains local
paths and should be reviewed before sharing.

The default scope is registered models/projects plus the Servus data folder.
**Include app, shared caches & development files** additionally scans
application source, the Python environment, frontend dependencies, development
artifacts and the configured Hugging Face Hub/Xet caches. Shared caches may
belong to other applications too. This is an inventory of these locations, not a
whole-computer disk analyzer. Independently installed tools and unrelated
package caches are outside the scope.

Accounting rules:

- **File size** means logical bytes. **On disk** uses Windows
  `FILE_STANDARD_INFO.AllocationSize` or POSIX allocated blocks. When allocation
  cannot be read, logical size is used and the number of estimated files is
  disclosed. Filesystem metadata is excluded.
- Files and hard links are counted once across overlapping locations. The most
  specific registered location owns the bytes; model paths take precedence at
  equal depth. An alias may show zero exclusive bytes and a “counted elsewhere”
  value.
- Project rows contain remaining files after their individually listed images,
  datasets, models and other contents. They are not additional inclusive totals.
- Symbolic links and Windows junctions are skipped to avoid unexpected
  traversal. Missing/unreadable paths are reported in scan notes; totals can
  consequently be partial.
- A scan is a live observation, not an atomic filesystem snapshot. A concurrent
  download or generation may change files during it. Rescan after jobs finish
  for a stable measurement.

Scanning runs on one background worker; the app stays usable. Up to 120 dated
total/category snapshots are saved in SQLite. Detailed paths are refreshed after
a server restart, rather than serving a stale inventory.

## Hardware

The sidebar's **Computer load** circle updates every 2.5 seconds while the app
is visible. Click it for CPU activity, system RAM pressure, GPU activity and
GPU-memory usage. Its value is the maximum available percentage, not a benchmark
or average: green below 50%, yellow 50–74%, orange 75–89%, and red at 90–100%.
The Servus-only resource circle uses the same colors and thresholds. Critical
load adds a subtle pulse; animations respect reduced-motion settings. Text
percentages and severity labels accompany colors.

RAM pressure is `(total - available) / total`, avoiding counting reclaimable OS
cache as unavailable memory. GPU metrics cover the first supported NVIDIA
device; unsupported readings are marked unavailable. Missing or stale samples
show an unknown state rather than a green reading. CPU measurements use a real
100 ms sampling interval, with a shared one-second backend cache; the circle and
Insights charts share the same frontend polling resource. These figures include
other applications and indicate utilization/capacity pressure, not hardware
damage.

The hardware page shows processor cores/threads, system RAM, free space on the
data drive, the first detected NVIDIA GPU and VRAM. Live charts sample
CPU/RAM/GPU usage; system figures include other applications. Servus process
readings cover the backend and its workers in source/browser mode, and can
include the desktop process tree in packaged mode. Browser overhead is not
attributed to Servus in source mode. See
[resource accounting](dictation.md#two-resource-counters). NVIDIA detection uses
`nvidia-smi`; other GPUs currently receive conservative CPU guidance.

The optional **Servus compute benchmark** measures fixed matrix, vector and
memory-copy workloads on CPU and CUDA. It produces an uncapped, versioned index
and retains raw repeated timings. Untested hardware has no score. See
[benchmark methodology](benchmark-methodology.md) for the formula, research,
workload definitions and limitations. This replaces the former 0–100 capacity
estimate.

Model architecture, free memory, precision, context, resolution, batch size and
adapters change memory requirements. These capacity estimates stay separate from
measured speed. Suggested text, SD, SDXL and LoRA settings are starting points,
not fit guarantees. The separate Model benchmark measures actual inference
latency, throughput and peak memory.

The source-mode **Set up recommended starter** action chooses a pinned
safetensors Qwen3 model using these capacity rules. The
[desktop welcome](desktop.md#install-and-chat) uses the same model family
selection with smaller GGUF downloads; its displayed download size is the
relevant one for an installer user.

| Hardware capacity                                 | Starter    | Approximate download | Initial context |
| ------------------------------------------------- | ---------- | -------------------- | --------------- |
| At least 12 GiB VRAM and 16 GiB RAM               | Qwen3-4B   | 8.1 GB               | 4,096           |
| At least 6 GiB VRAM and 12 GiB RAM, or 24 GiB RAM | Qwen3-1.7B | 3.5 GB               | 4,096           |
| Otherwise                                         | Qwen3-0.6B | 1.2 GB               | 2,048           |

The first matching rule wins. Open Chat and choose **Set up recommended
starter**. An already installed matching model is reused. Setup also assigns the
editable **Servus guide** skill, which explains hardware, storage and settings.
The agent can inspect current workspace facts through
`workspace_insights`. A small
model's tool reliability can be lower; no model guarantees valid decisions.

**Hardware warnings are off by default.** Enable them in Hardware to show
dismissible memory hints in Chat and the image studio. They do not block work or
change settings. Turn them off whenever preferred.

Pinned model sources and declared Apache-2.0 licenses:
[0.6B](https://huggingface.co/Qwen/Qwen3-0.6B/tree/c1899de289a04d12100db370d81485cdf75e47ca),
[1.7B](https://huggingface.co/Qwen/Qwen3-1.7B/tree/70d244cc86ccca08cf5af4e1e306ecf908b1ad5e),
[4B](https://huggingface.co/Qwen/Qwen3-4B/tree/1cfa9a7208912126459214e8b04321603b3df60c).
The selection formula belongs to Servus; it is not a publisher benchmark.

Implementation: `src/servus/modules/insights/`,
`frontend/src/features/insights/`. Allocation reference:
[Microsoft FILE_STANDARD_INFO](https://learn.microsoft.com/en-us/windows/win32/api/winbase/ns-winbase-file_standard_info);
system metrics: [psutil](https://psutil.readthedocs.io/).
