# Chat

[All guides](README.md) · [Home](../README.md)

Open **Chat** and use the **+** next to the model selector to import a model
from Hugging Face or select a complete local model folder. The repository
preview shows download size, architecture and the publisher's declared license.
A private/gated model can use a read token; tokens are held only for that import
and never written to chats or job records. Optional API connections are managed
in **Models > Providers**; see
[connections and workspaces](providers-workspaces.md).

Fresh desktop installs recommend a Qwen3 GGUF starter based on available
RAM/VRAM and offer a smaller download. The source-mode **Set up recommended
starter** action uses the separate Transformers starter. See
[first-run setup](desktop.md#install-and-chat) and
[starter selection](insights.md#hardware). **Assistant mode** is off in every
new chat. Turn it on to let the model operate Servus using the tools shown under
**MCP & tools**; see [the assistant guide](assistant.md). Turning it off during
an assistant task also requests cancellation. The external MCP connection has
its own separate off-by-default switch.

Choose a model and write a message. Models are imported once, loaded on demand
and reused for later replies. Servus remembers your last workspace, selected
chat/model and unsent browser drafts. After a restart, model files and
conversations are loaded from disk; no re-import is needed. The first reply
after a cold start can take longer while weights load.

<details>
<summary>On this page</summary>

- [Conversations](#conversations)
- [Model selection and residency](#model-selection-and-residency)
- [Sharing selected chats](#sharing-selected-chats)
- [Model compatibility](#model-compatibility)
- [Storage and limits](#storage-and-limits)
- [Model guidance and extensions](#model-guidance-and-extensions)

</details>

## Conversations

To explore the assistant's capabilities, open **Extensions → Chat Tools**. The
searchable directory describes web browsing, file downloads, project/model
actions, workflows, code and other built-in tools. Enable Assistant in a chat to
use the tools allowed for that chat; see [Chat Tools](extensions.md#chat-tools).

Chat search uses a shared, themed field with loading feedback, a clear button
and Escape-to-clear. The conversation list searches indexed titles and previews;
long conversations also have an in-chat search with previous/next results and
Enter/Shift+Enter navigation. Old search responses cannot replace the latest
results. Search does not change the selected model or draft.

**Settings → System usage** chooses Low, Moderate (default) or High allocation
targets for local models. The next model operation uses the saved choice. See
[system usage](resource-usage.md).

Conversation lists use indexed search and load 40 chats at a time. Selected
conversations receive committed changes and message deltas instead of polling
every 500 ms. **Settings → Application language** changes the interface; **Chat
settings → Model & memory → Measured performance** compares Speed, Balanced and
Long context configurations. See
[performance and language settings](performance-localization.md). Dictation uses
a direct microphone button in the composer; see [voice controls](dictation.md).

Replies render Markdown lists, tables and code. Each code block has a language
label, **Copy code** and **Download code**; **Copy message** copies the full
original reply, including its formatting. Servus asks models to use
language-labeled code blocks unless the user requests another output format.
Saved custom instructions remain unchanged.

The conversation is the main reading area. The compact header keeps the
Assistant switch, context control and **Settings** available. Use the panel icon
next to **Chat** to hide the conversation list; **Show chats** brings it back.
The message box starts small and grows with your draft, up to a scrollable
limit.

**Settings** has three sections:

- **Conversation:** title, instructions and response parameters, plus export,
  duplicate, archive/restore and permanent deletion. Unsaved form edits survive
  switching between settings tabs.
- **Tools & workspace:** Assistant mode, run limits (32 decisions / 30 minutes
  by default), MCP connections, container workspace selection and model skills.
  Workspace access remains off until explicitly connected.
- **Model & memory:** automatic/manual context capacity, balanced or speed-first
  GGUF placement, preferred context (64k by default), optional ceiling, memory
  reserve, per-chat compaction, model profiles/imports/providers and
  loaded-model unload/reset controls. **When idle → Keep loaded (default)**
  keeps the model ready between messages. Optional **Unload after** durations
  free memory automatically; **Unload now** frees it immediately. This idle
  policy is shared across the app and persists after restarting.

### Working memory and the context window

A context window is the amount of text a model can see for one step, measured in
tokens (small pieces of text). Instructions, recent conversation, explicitly
shared chats, OCR text, tool definitions/results and space for the response all
count. It is separate from the conversation saved on disk, and it is not the
model file's size.

Local assistant decisions reserve **1,536 tokens** for their response. Context
is now selected automatically from model metadata and available memory, or
manually per conversation. Ordinary replies use their chosen response-length
reserve. See [the equations, controls and proof limits](automatic-context.md).
All completed turns and explicitly selected references are considered before
fitting; no fixed six/ten-turn prefilter remains.

Before each local assistant step, Servus measures the rendered prompt with the
actual tokenizer. With compaction on (default), older background turns can be
omitted and tool results become marked JSON excerpts. Instructions, the current
request and completed tool decisions stay intact. Full saved history/results are
preserved. With compaction off, oversized requests fail without shortening
selected context. This is lossy working-context fitting, not an automatic
generated summary.

Automatic capacity is recomputed when loading or changing allocation settings.
Choose Manual in Model & memory for a fixed per-chat capacity. More context uses
more memory and can slow processing; it never raises the model-declared limit.

### Permanently delete a conversation

Select a chat (or choose it under **Archived chats**), open **Chat settings >
Conversation > Delete chat**, review its counts and type its exact name.
Deletion removes its folder, messages, attached screenshots, owned task history
and tool/approval records. Running work that uses the chat must finish or stop
first. Other chats' reference settings are updated so they no longer select the
deleted chat.

Models, project downloads/outputs, exported backups and independent
copied/branched conversations stay. Previously copied information in another
conversation is not erased. This is ordinary permanent file deletion, not secure
disk erasure. Catalogue changes and cleanup intent commit together; if files are
locked, the UI reports pending cleanup and Servus retries it on restart. Linked
paths or registered models inside the chat folder block deletion. The assistant
cannot bypass the human confirmation; deletion is exposed through the UI/HTTP
application service, not an agent tool.

API: `GET /api/text/chats/{id}/deletion` previews counts;
`DELETE /api/text/chats/{id}` accepts `{"confirmation":"Exact chat title"}` and
returns `deleted`, `cleanup_pending` and an optional cleanup message. Existing
archive/restore remains `PATCH /api/text/chats/{id}` with `archived`.

Message actions share one compact row: copy, edit/retry or regenerate, and
branch. Hover for a label, or reach each labeled button with the keyboard. The
conversation list keeps profiles and archives at the bottom.

- **New chat** starts a separate conversation with no shared context.
- Search looks through saved chat titles and their latest-message preview.
- Enter sends; Shift + Enter adds a new line. Replies appear progressively as
  the local model writes them. You can switch chats while a reply continues.
- **Stop reply** requests cancellation between generated tokens. Completed
  partial text is kept and marked stopped. Failed/stopped turns are excluded
  from future model context; their visible text is retained.
- Chat settings edit the title, instructions, creativity, response length and
  context window. Response parameters are locked while a reply is running;
  settings remain openable to inspect model memory and tools.
- Archive keeps the chat and files. The chat rail's Archived view lets you
  restore it. Export downloads a JSON copy; copy buttons copy individual
  messages.
- Replies render Markdown, lists, tables and code. Raw HTML does not execute and
  image references do not load remote images.

## Model selection and residency

Sending a message makes that chat the current model selection. Opening another
chat, typing a draft or changing its settings does not switch the loaded model.
Only one local inference model is kept loaded; chats that use the same model and
memory configuration reuse the existing weights. Conversation histories remain
separate.

If a reply, agent, workflow, training run or other compute task is already
active, it finishes first. After temporary model work finishes, Servus restores
the model and memory settings from the last submitted chat message. Unsent
setting changes apply on the next send. Downloads have a separate queue and do
not hold this up. Sending in an API chat uses that provider; once model work
drains, the idle local model is released.

**Unload now** and **Reset worker** suspend this selection; browsing and
background polling do not reload it. Sending a new message can prepare it again.
Optional idle unloading still applies. A failed or cancelled reply, or a failed
preparation, suspends automatic restoration until another message or explicit
API activation. Preparing a model never merges histories, sends a message,
enables Assistant mode or replays earlier work.

The explicit control endpoint `POST /api/text/chats/{chat_id}/activate` remains
available to integrations, but normal UI browsing does not call it. It returns
the current selection immediately, with `waiting`, `loading`, `ready`, `error`
or `unloaded` status. The same status is available as `chat_focus` in
`GET /api/runtime`. Selection is session-local; reopening the app restores the
visible conversation, and its next message loads the model. Loading jobs are not
automatically replayed after a crash.

### Slow or stalled GGUF replies

Assistant mode supplies tool instructions as well as the conversation, so even a
short greeting can require processing thousands of input tokens. A large model
split between CPU and GPU can be especially slow when other applications consume
RAM/VRAM. The bottom-left **Computer load** circle opens live resource readings.
For casual conversation, Assistant mode can be turned off; for constrained
hardware, use a smaller model or the speed context preference.

GGUF replies and assistant decisions report prompt-token processing and output
activity. Servus requests non-reasoning output through the pinned llama.cpp
runner's explicit reasoning controls. Once generation starts, three minutes with
no advancing prompt processing or new output stops the worker with a retryable
error. Transport keepalives and memory-monitor updates do not reset that timer.
A progressing generation still has the existing 30-minute model-task ceiling,
and the assistant's overall time limit still applies. Saved work remains
available; failed tasks do not automatically reload the model.

Runner protocol reference:
[llama.cpp b12445 server documentation](https://github.com/ggml-org/llama.cpp/blob/b12445/tools/server/README.md)
(`return_progress`, `prompt_progress`, reasoning controls).

## Sharing selected chats

The **Isolated / Chat context** button lets you select up to four other
conversations. Click **Save context** to apply the selection to the next
message.

Sharing is **one-way** and **not transitive**. If A can see B and B can see C, A
receives B's completed conversation messages, not C's original transcript.
However, if B's own visible replies contain information learned from C, that
text is part of B's conversation and can be shared. This feature controls model
input; it is not a multi-user access-control boundary.

Only completed user/assistant pairs are shared. Each send captures its own
snapshot; subsequent source edits cannot change a queued reply. With compaction
on, oldest whole source turns are removed first, then oldest
current-conversation turns. A current message or instructions that alone exceed
capacity fail explicitly. With compaction off, no selected turns are removed.

Every reply records the source chats and turn counts actually included. Omitted
turns are reported in the UI. Removing a shared chat affects future input
selection; it does not erase earlier replies or facts already copied into the
current conversation. Start a new isolated chat for a fresh context. Restore an
archived source or remove it from context before sending again.

## Model compatibility

Transformers models use the installed 4.57 runtime and standard safetensors
weights. Supported configuration families are Qwen2/Qwen2.5, Qwen3, Llama,
Mistral, Gemma/Gemma2, Phi/Phi3, GPT-2, GPT-NeoX, Falcon, Granite, OLMo/OLMo2
and SmolLM3. Models must supply a compatible chat template and tokenizer.
[GGUF chat models](gguf.md) use a separate llama.cpp backend, including the
newer qwen35 architecture. Architecture support does not guarantee that every
fine-tune or quantization works.

A local folder needs `config.json`, `tokenizer_config.json`, tokenizer
vocabulary, a chat template (in the tokenizer config or `chat_template.jinja`)
and `model.safetensors` or a complete safetensors shard index. Local files are
used in place. A single weight file alone is insufficient.

GPTQ/AWQ/bitsandbytes pre-quantized weights, arbitrary remote-code
architectures, vision/audio chat and text-model training are not implemented.
Screenshot attachments provide local OCR text, not full vision.
[Web tools](web-tools.md) are available with Assistant mode on. Language models
may still claim capabilities they do not have; tool cards show actual results.
Local models generate on your machine. When you explicitly choose an API model,
the provider notice explains what is sent externally.

An opt-in validation model is
[Qwen/Qwen2.5-1.5B-Instruct](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct),
revision `989aa7980e4cf806f80c7fef2b1adb7bc71aa306`. Its publisher declares
Apache-2.0. Its model download is approximately 3.10 GB. Weight licensing is
separate from Servus's MIT application license.

The 4B Transformers starter is
[Qwen/Qwen3-4B](https://huggingface.co/Qwen/Qwen3-4B/tree/1cfa9a7208912126459214e8b04321603b3df60c),
also Apache-2.0, at the pinned revision in that link. Qwen3 uses its
non-thinking template for both ordinary replies and tool decisions. Real local
tool decisions were validated with this model. Other compatible chat models can
be selected, but tool reliability varies.

## Storage and limits

```
data/text-models/<repository>--<revision>/  # downloaded weights/tokenizer
data/chats/<chat-id>/chat.json             # conversation and settings
data/chats/<chat-id>/<message-id>.request.json
data/library.sqlite3                      # catalogue
```

Request snapshots include conversation turns, selected references,
context/compaction settings and model revision. They stay on your machine.
Archives preserve them; the confirmed permanent-delete action removes chat-owned
files.

Current limits: 20,000 characters per user message, 4,000 characters of chat
instructions, 250 turns per chat and a 2,000,000-token application context
guard. Actual capacity is limited by the model and available memory; output
limits depend on the backend/model. Start another chat and explicitly reference
the old one to continue past the turn limit.

Both ordinary chat and Assistant use the selected automatic/manual context
policy. Assistant has a bounded decision loop and its own output reserve.
Actions appear as they complete, followed by the answer; raw JSON decisions are
not streamed into the conversation.

The supervised inference process coordinates model execution; downloads use a
separate queue. It unloads image weights before text inference and text weights
before image/training work. Automatic Transformers admission uses a fixed
measured device; manual mode retains ordinary placement/offloading. CPU
inference is supported more slowly. CUDA remains optional proprietary platform
software as described in the licensing guide.

All chat implementation is included under MIT. Transformers, PyTorch and the
Markdown packages retain their own open-source licenses. No messages or model
outputs are uploaded to GitHub. Local models keep inference on this computer; an
explicitly selected API connection sends chosen context and authorized tool
results to that provider. See
[API connections and workspaces](providers-workspaces.md).

## Model guidance and extensions

Starter selection chooses Qwen3-0.6B, 1.7B or 4B using the machine's memory. See
[Insights](insights.md) for the exact rules, pinned revisions, memory guidance,
measured PC benchmark and optional warnings. Setup assigns the Servus guide
skill; **Enable the Servus guide skill** also attaches it to an already
installed recommended model.

**Model skills & tools** opens [Extensions](extensions.md). Enabled skills
assigned to the current model apply to future replies and are recorded in
request snapshots. They do not turn on Assistant mode. External MCP tools
require Assistant mode, an enabled connection, assignment to that text model and
an explicit tool allowlist.
