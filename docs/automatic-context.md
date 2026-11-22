# Automatic context and working memory

[All guides](README.md) · [Home](../README.md)

Servus chooses context when a model loads. Chat settings > Model & memory offers
**Automatic** (default), **Manual**, an optional automatic ceiling, and a memory
reserve. A preview shows the estimate and the model's declared limit. A loaded
model shows its current allocation instead of subtracting its resident weights
twice. Changing allocation settings reloads the model on its next use. Unloading
and reloading recalculates against current free memory.

**Settings → System usage** applies a shared Low (40%), Moderate (65%, default)
or High (90%) memory target and CPU thread budget. Context planning observes
this target as well as currently available memory. Per-model controls remain
available. See [system usage](resource-usage.md) for runtime coverage and the
distinction between allocation targets and instantaneous utilization.

Automatic compaction defaults **on for each conversation**. Turn it off in the
same panel to reject oversized requests without trimming. Profiles, workflow
text steps and saved agents use the same context controls. Clicking a saved
conversation's title opens Rename conversation.

<details>
<summary>On this page</summary>

- [What is being optimized?](#what-is-being-optimized)
- [Where the numbers come from](#where-the-numbers-come-from)
- [What can be proved?](#what-can-be-proved)
- [Compaction contract](#compaction-contract)
- [Code and validation](#code-and-validation)

</details>

## What is being optimized?

For a placement of weights on devices, find the largest supported context that
fits **every** measured memory budget. The previous GPU-first policy gave the
27B Q3_K model only 17,664 tokens despite its 262,144-token model limit: all 66
layers occupied most of the GPU budget. A higher hardware score cannot create
spare VRAM; placement is the adjustable tradeoff.

GGUF now defaults to **balanced placement**. First obtain a verified speed-first
baseline: the most GPU layers that fit 1,024 tokens, then the largest context at
that placement. If this already reaches the preferred context, retain it.
Otherwise scan lower GPU-layer counts in descending order at
`T = floor(min(model limit, user ceiling, preferred context) / 256) * 256`. The
first feasible placement maximizes GPU layers **among placements supporting T**,
provided the scan completes. Allocate T at that placement. The preferred context
defaults to **65,536**, and is editable; this is an explicit product preference,
not a scientific constant or a minimum promise. It does not cap a larger
speed-first baseline.

The scan checks both host RAM and VRAM and does not assume feasibility is
monotone across placements. If no checked placement meets the target, or the
placement scan reaches its 30-second planning budget, retain the verified
baseline and explain that in the preview. This bounded search does **not** claim
to find the globally largest context across all placements. A target probe
already in progress has its own 30-second subprocess timeout. Choose **Faster
replies** to keep the previous GPU-first policy. Actual speed is not inferred
from layer count; CPU offload may be slower. Explicit model GPU-layer counts
take precedence over both policies. Transformers still uses its supported
single-device projection; it does not acquire GGUF-style partial offload.

The 0.18.1 native check on this PC selected **65,536 tokens with 53/66 GPU
layers**, loaded exactly that context, and answered a **25,086-token** input
without compaction. These numbers reflect the measured free memory at that time,
not a promise for other workloads.

For device `d`, define:

```text
F[d] = currently available bytes
R[d] = max(user minimum reserve in bytes, ceil(total device bytes / 10))
A[d] = max(0, min(floor(total_device_bytes[d] * preset_percent / 100), F[d] - R[d]))
M[d,C] = weights[d] + cache[d,C] + compute[d,C]
L = min(model-declared limit, optional user ceiling, 2,000,000 software guard)

Choose C in {1024, 1280, 1536, ...} such that:
    C <= L
    M[d,C] <= A[d] for every device in the estimate
```

The 10% margin is a configurable-policy floor, **not a scientific constant**.
The user chooses the minimum reserve; manual mode bypasses automatic admission.
The 2,000,000-token software guard bounds the current application interface, not
future hardware capabilities. No hardware score participates in these equations.

## Where the numbers come from

**GGUF:** read architecture/context/layer metadata from the actual file,
including imports made before the catalogue supported large contexts. The pinned
llama.cpp `llama-fit-params --fit-print on` dry-allocation estimator supplies
per-device weights, context and compute allocations. It understands the
runtime's architecture, quantization, hybrid/recurrent state and placement,
unlike a single dense-transformer formula. Servus parses only numeric device
rows; no printed shell command is executed. It rounds each reported MiB
component upward, bounds process time, serializes probes and caches allocation
shapes by model/runtime file signatures. Free memory is sampled separately on
each plan.
[Pinned estimator implementation](https://github.com/ggml-org/llama.cpp/blob/b12445/tools/fit-params/fit-params.cpp),
[runtime fitting documentation](https://github.com/ggml-org/llama.cpp/blob/master/tools/fit-params/README.md).

**Transformers:** count floating-point parameters from safetensors headers
without importing model code. Parameters are allocated at 2 bytes on CUDA and 4
bytes on CPU. For a dense model with `N` layers, `Hkv` key/value heads, head
dimension `D`, cache element size `s`, batch 1 and context `C`:

```text
weights = parameter_count * s
KV(C) = 2 * N * Hkv * D * s * C
```

The factor 2 is for keys and values. Grouped-query attention uses **KV heads**,
not the larger query-head count. Sliding-window layers are conservatively
treated as full-window layers here. GGUF uses the native projection instead, so
this formula is not misapplied to hybrid models.
[GQA paper](https://arxiv.org/abs/2305.13245),
[PagedAttention paper on KV-cache management](https://arxiv.org/abs/2309.06180).

Transient tensors are also included. With query heads `Hq`, hidden dimension
`H`, intermediate dimension `I`, vocabulary `V`:

```text
projection/MLP allowance = s*C*(8*max(H,Hq*D) + 4*I)
dense fallback scores   = 4*Hq*C*C
full prefill logits     = 4*V*C
```

For supported Qwen2/Qwen3 CUDA models, Servus instead requires efficient SDPA
and requests only the last-token logits (`4*V`). The quadratic score matrix is
excluded **only while the runtime disables the math fallback**. If no compatible
efficient kernel exists, the request fails with a manual/GGUF alternative,
rather than silently using an unbudgeted kernel. The existing GQA adaptation
preserves causal/padding masks. Other model families and CPU use the
conservative dense fallback projection. Automatic Transformers placement is a
single measured CUDA device or CPU, not Accelerate's unconstrained automatic
offload. [FlashAttention research](https://arxiv.org/abs/2205.14135),
[PyTorch backend selection implementation](https://github.com/pytorch/pytorch/blob/main/torch/nn/attention/__init__.py).

These transient allowances and runtime reserves are engineering estimates; they
are not a formal upper bound for every allocator, driver or model
implementation. Unsupported tensor layouts or missing architecture dimensions
require manual settings. CUDA devices are measured separately; custom CUDA
device remapping requires manual settings rather than guessing device
identities. Managed GGUF automatic sizing currently targets CPU/NVIDIA CUDA, not
unmeasured Metal/Vulkan devices.

**API providers:** use the verified context limit configured for that remote
model, optionally reduced by the user's ceiling. Local VRAM does not limit a
remote provider. Token admission uses a conservative UTF-8 byte estimate plus
message/tool overhead because providers do not expose a common exact tokenizer.
Actual returned usage remains authoritative; unusual tokenizers or provider-side
instructions can still cause rejection. An API connection's monthly budget and
tool permissions remain enforced.

## What can be proved?

`core/context_budget.py` searches indices of the 256-token grid. Under a
monotone feasibility predicate, it maintains:

1. All candidates at or below `low` are feasible (zero is the no-allocation
   sentinel).
2. All candidates above `high` are infeasible or outside the cap.
3. Each iteration strictly reduces `high - low`.

Therefore it terminates in `O(log(L/256))` probes and returns the largest
feasible aligned candidate. The application independently checks the returned
candidate against every device budget and the model/user limits. CPU/GPU
placement has competing budgets and is **not** assumed monotone: GGUF scans
eligible placements before the context search.

The maximality result is conditional on monotonicity of the chosen allocation
projection. Kernel changes can make real allocation curves less regular; the
final budget check still verifies the selected estimate, but it does not prove
global optimality across kernels or placements. Another app can allocate memory
after sampling. Thus there is **no mathematical guarantee against all
out-of-memory errors**. The inference process remains supervised and can be
unloaded/restarted. This implementation never changes quantization, extrapolates
RoPE or increases a model's declared context limit automatically.

Larger context can also weaken retrieval quality and increase latency. A model's
supported window is not a promise that every fact in it will be used reliably.
[Lost in the Middle](https://arxiv.org/abs/2307.03172).

## Compaction contract

Let `T` be the rendered input token count, `O` the output reserve and `C` the
allocated context. Admission requires `T + O <= C`. Local models count their
actual chat template and tokenizer; ordinary replies reserve the selected reply
limit, and local assistant decisions reserve 1,536 output tokens. Provider
decisions currently reserve up to 2,048, bounded by their configured output
limit.

With compaction on, ordinary chats remove the oldest complete
reference/conversation turns as needed. Assistant sessions keep system
instructions, the current request and every tool-call decision intact, then
remove older background turns and replace oversized tool payloads with
explicitly marked valid-JSON excerpts. Full messages/results stay on disk. This
is **lossy working-context compaction, not a generated summary or permanent
memory**. It may omit facts, and the model is told that omitted details are
unknown. The UI reports omitted turns and shortened results.

With compaction off, selected reference chats, prior turns and tool payloads are
not silently shortened by this context layer. If the input plus output reserve
does not fit, Servus stops before dispatch. Source-specific limits still exist:
a webpage reader may return an excerpt and a screenshot reader may return OCR
text; turning compaction off cannot recover data those tools never returned.
Current instructions or a current request that alone exceeds capacity fail
explicitly in either mode.

## Code and validation

- Pure policy: `core/context_budget.py`, shared options:
  `core/model_execution.py`.
- Admission: `modules/chat/memory.py`; metadata projection:
  `modules/models/tensor_memory.py`.
- Runtime adapter: `infrastructure/llama_cpp/estimator.py`; enforced attention:
  `runtime/engines/attention.py`.
- Request fitting: `modules/chat/context.py`, `modules/assistant/context.py`,
  `modules/providers/context.py`.
- Reusable UI: `frontend/src/shared/model/ContextSettings.tsx`.
- Unit/integration checks cover maximal search, device budgets, model caps,
  exact off-switch semantics, persistence, and reuse of loaded allocations.
  Opt-in native checks: `scripts/smoke-assistant-context.py --auto-context` and
  `scripts/smoke-auto-context-transformers.py`.
