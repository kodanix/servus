# System usage

[All guides](README.md) · [Home](../README.md)

Open **Settings → System usage** and select a preset. Changes save immediately,
survive restarts and are shared by all windows using this Servus installation.
**Moderate is the default.** The command palette also links to this setting.

| Preset   | Memory target                     | CPU thread target          |
| -------- | --------------------------------- | -------------------------- |
| Low      | 40% of each device's total memory | 40% of logical CPU threads |
| Moderate | 65%                               | 65%                        |
| High     | 90%                               | 90%                        |

Thread counts round down, with at least one thread. Settings shows the resulting
count on this computer. Percentages are allocation policies, not benchmark
scores or guarantees of instantaneous utilization. GPU activity can still reach
100% while executing a kernel. Browser/UI overhead, dependency allocations and
external containers are not subject to a process-wide hard quota.

## When changes take effect

The next local model operation reads the saved preference. An operation already
executing finishes with its current allocation. A resident model is reloaded
when the next operation needs a different preset; changing the setting alone
does not start inference or download a model. The next speech request uses the
new CPU target, subject to the existing four-thread speech ceiling.

Automatic chat context and placement reuse the existing architecture-aware
memory planner. For each measured device:

```text
target = floor(total_bytes × preset_percent / 100)
reserve = max(user_minimum_reserve, ceil(total_bytes / 10))
budget = max(0, min(target, available_bytes - reserve))
```

The planner fits weights, cache and working allocations inside every device
budget and the model's declared context limit. Other applications' memory use
can reduce the available budget further. A larger preset permits more memory; it
cannot make a model exceed its supported context or guarantee a particular
speed. See [automatic context](automatic-context.md) for the estimator and its
limits.

Manual context bypasses automatic context admission. Explicit GGUF GPU placement
remains in effect; an automatic context must still fit that placement's budgets.
Explicit GGUF thread counts are preserved in saved model settings and capped at
the current system-usage target when launching. Manual settings are not silently
rewritten.

## Runtime coverage

- **GGUF:** automatic RAM/VRAM planning uses the preset; both generation and
  batch/prompt CPU thread arguments are bounded. Allocation identity includes
  the preset, preventing reuse of a context planned for a different budget.
- **Transformers:** automatic context uses the same memory target. PyTorch
  receives the CPU thread count and a CUDA allocator fraction for each visible
  GPU.
- **Images and training:** the shared PyTorch worker receives those CPU/CUDA
  settings. Low and Moderate image generation use model CPU offload to reduce
  VRAM residency. Image/training settings are retained; an operation can still
  need a smaller workload or larger preset. There is no general hard RAM quota
  for these pipelines.
- **Dictation:** the speech worker uses up to the lesser of four threads and the
  preset's CPU count, reloading its warm model if the thread setting changes.
- **Remote API models:** local allocation limits do not change a provider's
  memory, context or billing. External container workloads keep their separate
  resource settings.

Model configuration benchmarks plan under the current preset and record it.
Changing the preset during a comparison invalidates the affected samples.
Applying a measurement from a different preset, or an older measurement without
a recorded preset, requires re-measuring; it is not presented as a measurement
of the new allocation.

## Implementation and checks

The pure policy is in `core/resource_policy.py`; persistence is in
`infrastructure/persistence/resource_settings.py`. It uses the existing
transactional `settings` catalogue without a new migration.
`GET/PUT /api/system/resources` uses strict, generated response contracts and
the existing trusted-client checks. The setting appears in Settings and the
command palette; advanced explanations stay collapsed.

Tests exercise multi-device budgets, unavailable memory, CPU count boundaries,
persistence, invalid input, resident-model invalidation, preserved per-model
overrides and stale benchmark rejection. Browser checks cover saving/reloading,
failed-save rollback, keyboard-friendly controls, both themes, narrow screens
and localized Settings. Native smoke checks validate PyTorch control calls and
the installed llama.cpp thread flags without loading or generating with a model.
