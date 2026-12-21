# GGUF chat models

[All guides](README.md) · [Home](../README.md)

GGUF chat runs through [llama.cpp](https://github.com/ggml-org/llama.cpp).
Existing Transformers safetensors models keep their original runtime. A GGUF
carries its tokenizer, architecture metadata and chat template inside the weight
file; it does not need Transformers configuration files.

> [!TIP]
> Looking for an easy start? **Models → Chat models** lists tested models that
> download with one click. See [Choosing a model](choosing-a-model.md). This
> page covers importing any other GGUF model.

## Import and use

1. Open **Chat**, then the **+** beside the model selector.
2. Paste a Hugging Face repository or a direct GGUF file link and select
   **Inspect model**.
3. Choose **one quantization file**. Its size is the selected download, not the
   sum of all variants. Split files automatically include every required
   numbered shard. Projectors, patches and known specialized-fork variants are
   disabled with explanations.
4. Keep automatic context sizing for hardware-aware allocation. Optional
   **Memory settings** control GPU placement, CPU threads (0 means automatic)
   and the saved runtime context. To fix a conversation's capacity, use **Chat
   settings → Model & memory → Manual**. The saved runtime default of 8,192
   tokens is not a universal automatic context limit. See
   [context planning](automatic-context.md).
5. Import, then select **Use**. The same model works for normal streaming
   replies and Assistant tool decisions. Assistant remains opt-in; model quality
   determines how reliably it follows tools.

**Local file or folder** accepts a GGUF file, the first split shard, or a folder
with exactly one usable variant. Files stay in place. A complete Transformers
folder still works. Installed GGUF models expose **Memory settings** in the same
dialog; changes apply on the next request and restart that model when necessary.

The Models database recognizes GGUF chat candidates and opens the same selector.
Automatic chat context plans the actual runtime allocation within model and
hardware limits. The reply-length limit reserves output space within that
allocation; it is not the total context size.

Assistant steps reserve 1,536 response tokens and automatically fit older
history/tool payloads to the remaining measured token budget. Full saved
messages and action results stay intact; a collapsed Context detail reports what
was omitted. Raising capacity is only necessary when essential instructions plus
the current request cannot fit, or when you want more history available. See
[Chat working memory](text.md#working-memory-and-the-context-window).

## Runtime and compatibility

- Bundled runtime is official llama.cpp **b12445**, pinned by release URL and
  SHA256 per archive in `infrastructure/llama_cpp/installation.py`. First GGUF
  import installs it on the download lane. Model downloads remain separate from
  inference.
- Managed builds: Windows x64 CPU or CUDA 12.4 (NVIDIA detected) and Ubuntu x64
  CPU. Servus supports Windows and Linux only. Other
  platforms/builds can set `SERVUS_LLAMA_SERVER` to an absolute path to a
  compatible, locally installed `llama-server`; that is a trusted operator
  setting, never a model-supplied executable.
- Runtime directory: `data/runtimes/llama.cpp/`. Startup diagnostics:
  `data/llama-server.log`. Models stay in the shared text-model library and
  project deletion does not remove them.
- Server binds a random **loopback-only** port with a private ephemeral
  authentication token. Built-in llama.cpp tool/MCP environment settings are
  stripped. Servus owns the existing permission-controlled tool loop. No shell
  command is taken from model metadata.
- The disposable inference worker owns the server. Unload, idle unloading,
  cancellation, failure and shutdown release it. Windows job-object ownership
  also kills it if its owning worker is terminated. The supervisor waits for
  child termination before reporting unload complete.
- RAM includes the worker and llama-server. PyTorch GPU allocator counters
  cannot measure llama.cpp; those fields are unknown, not zero. Native timings
  report input/output tokens, first-token latency and throughput. Peak RAM is
  sampled, not an allocation trace.

**This is not a universal model runtime.** Stock llama.cpp must support the
GGUF's architecture and quantization. The publisher's ternary/Bonsai files
require a special fork; patch files and vision projectors are not standalone
chat models. GPTQ/AWQ/bitsandbytes, arbitrary remote Python code, and multimodal
GGUF inputs are not enabled. Safetensors architectures unsupported by the
installed Transformers version still need a supported GGUF conversion or another
runner. Unsupported load errors point to the runtime log rather than claiming
missing Transformers files.

The runner is MIT-licensed; imported weights retain their publisher licenses.
Optional NVIDIA runtime/driver components have NVIDIA licenses, as with existing
CUDA PyTorch. CPU-only operation does not make Windows or all separately
installed software open source. See [open-source boundaries](open-source.md).

## API and assistant tools

- `POST /api/text/models/inspect`: `source`, optional `token` and `filename`.
  GGUF previews include `variants`, `selection_required`, `filename`, `files`,
  `file_sizes`, `size_bytes`, `revision`, and `backend`.
- `POST /api/text/models/hub`: the same fields plus
  `runtime_config: {context_window, gpu_layers, threads}`. Selected filename and
  pinned revision survive retries; tokens never persist.
- `POST /api/text/models/local`: `path`, optional `runtime_config`.
- `PATCH /api/text/models/{id}/runtime`: validated memory settings; GPU layers
  -1 = automatic, 0 = CPU, 1..1000 = explicit; threads 0..256; context
  1,024..131,072 and no higher than the model's declared capacity.
- `GET /api/text/models/{id}/removal`: what removing the model would do:
  `deletes_files`, `freed_bytes`, `kept_path`, the number of `chats` and
  `profiles` that use it and the `replacement` model they move to.
- `DELETE /api/text/models/{id}`: removes the model. Only files Servus
  downloaded into its chat-model folder are deleted; a model added from a local
  path is unregistered and its file is kept. Refused while the model is
  downloading, replying or during storage maintenance.
- `inspect_model` and `import_model` accept the selected GGUF `filename` for
  text models. They share the UI's importer and compatibility checks. They never
  import all variants implicitly.

## Validation artifacts

- `scripts/smoke-gguf.py` runs real chat, child-process unloading,
  cancellation/restart and an assistant `list_models` call in an isolated
  catalogue. The live worker must be idle and unloaded.
- Real tests: Qwen3.5-0.8B Q4_K_M and the requested
  Huihui-Qwen3.8-27B-abliterated **Q3_K**, whose GGUF architecture is `qwen35`.
  The 27B file is 13,500,736,800 bytes; this is a compatibility smoke test, not
  a quality benchmark of all quantizations.
- Regression coverage includes malformed metadata, split shards, variant
  filtering, one-file selection, pinned retry inputs, saved memory settings,
  external-shard backups, and the responsive quantization UI.
