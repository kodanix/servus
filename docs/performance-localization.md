# Performance and language settings

[All guides](README.md) · [Home](../README.md)

Open **Settings** at the bottom of the sidebar. Its compact rows show language,
appearance, system usage, microphone and About controls. Search is available
only inside **Application language**: find a language by its native name,
English name, localized name or code, including searches without accents.
Changing language persists on this device and reloads the interface; saved
drafts and server-side jobs remain intact. Workspace search shortcuts still open
the appropriate Settings section.

The interface includes English, Chinese, Hindi, Spanish, French, Arabic,
Bengali, Portuguese, Russian, Urdu and Hungarian. Arabic and Urdu use
right-to-left layouts; code, paths and workflow coordinates keep their natural
direction. Dates and numbers use the selected locale. User messages, model
replies, custom names, prompts, code and paths are never automatically
translated. Built-in category and extension labels are localized without
changing saved records. The desktop shell shares the same catalogs and remembers
the chosen language for startup, native menus and dialogs; first launch uses a
supported operating-system language. External provider errors, logs and
unrecognized runtime diagnostics retain their original wording.

The catalogs contain 3,474 source messages. A broader correction pass covers
terminology, navigation, model setup, project templates, hardware guidance,
permissions, billing, deletion and startup, with additional Hungarian rewrites.
Chat Tools labels and capability descriptions support all eleven languages;
expandable raw definitions preserve the original server metadata. Automated
coverage checks do not certify natural wording: complete native-speaker
proofreading of all entries is still outstanding. Language selection is
independent of speech recognition and the language a chat model speaks. See
[translation maintenance](localization.md).

## Measured model configurations

**Settings → System usage** selects Low (40%), Moderate (65%, default) or High
(90%) allocation targets for local models. It saves immediately and applies to
the next model operation. These are CPU-thread and model-memory targets, not a
hard total-app utilization limit. See [system usage](resource-usage.md). Model
comparisons record the preset and must be rerun when it changes.

Use **Chat settings → Model & memory → Measured performance**, or the benchmark
area in **Insights**, to compare a local model on this computer:

- **Speed:** a smaller context, prioritizing GPU placement where the backend
  supports it.
- **Balanced:** a larger everyday context within the available memory budget.
- **Long context:** the largest context verified among the comparison's
  candidates.

Choose **Short chat**, **Documents**, or **Tool decisions**. Each configuration
gets a cold run followed by a warm run using the selected synthetic workload and
deterministic sampling. Results separate loading, first-token latency, decode
tokens/second, actual input/cached token counts where the backend reports them,
and sampled peak memory. A failed configuration is shown as failed, never as a
measured success. Configuration names describe the intended tradeoff; Speed is
not guaranteed to win on every model.

Comparisons run only when requested, use the compute queue, can be cancelled,
and save their inputs for retry. They temporarily unload the current model.
Applying a measured result changes the conversation's context and, for GGUF, the
model's shared allocation settings. Application is blocked while the chat is
running or if the installed weights have changed. Other conversation
instructions and tool permissions are preserved.

Long context uses a bounded doubling search over the existing model/hardware
allocator and retains the largest successful candidate if a larger request falls
back. This is not a proof of the maximum over all possible placements. Document
prompts scale with the requested context, capped at approximately 48,000
characters; the tool workload contains eight simulated definitions and executes
no tools. These are repeatable workload probes, not accuracy evaluations or
full-context stress tests. Different context sizes can produce different
document prompt lengths, so compare their reported input counts as well as
latency. Memory is sampled; it is not an exact allocator-level maximum. Compare
under similar machine load before drawing conclusions from small differences.

GGUF requests explicitly enable prefix-cache reuse. Repeated prefixes can avoid
some prompt processing when the same model, slot and context are still
available. Switching models, evicting a slot, changing the prefix or restarting
the worker can discard that benefit. Servus reports observed cache counts rather
than assuming every turn is cached.

## Chat and assistant changes

Assistant decisions start with at most two relevant application schemas plus
`discover_tools`. A names-only directory lets the model discover additional
definitions, with at most five application schemas loaded at once. Discovery
searches the caller's already-permitted tools and cannot grant permissions.
Ordinary greetings should use no tools. Search keywords are currently English;
models can translate their intent or use exact names. The existing tool
dispatcher still checks permissions, arguments, audit state and deletion rules.

The browser subscribes to `/api/changes`, a local server-sent event feed of
committed record identifiers. Events invalidate the affected resources. Selected
conversations use revision-based message deltas, retaining unchanged message
objects and memoized rendered bodies. Idle conversations no longer perform a 500
ms fetch. Resource telemetry still samples periodically because CPU and memory
change independently of saved records.

SQLite migration 4 maintains a separate conversation-summary table and full-text
index transactionally. The chat list searches titles and latest-message previews
and loads 40 conversations at a time. It does not read every transcript to build
the list. Full history remains in the existing conversation records and portable
files. The legacy list endpoint remains available to integrations.

Migration 5 adds durable per-message revisions and a conversation epoch. Updates
read changed rows; streaming updates avoid rebuilding and hashing the entire
history in Python. The portable JSON is refreshed at terminal states. SQLite
still updates the stored conversation JSON, so storage writes are not claimed to
be constant-time. Structural changes and unavailable epochs return a complete
snapshot. Legacy missing or duplicate message identifiers are normalized
deterministically during migration/read.

Histories above 80 messages render a bounded virtual list with measured row
heights. Search can jump to older messages, and scrolling to read an older turn
pauses automatic following. Events publish only after commit; rollback produces
no change event. Reconnects request durable changes; the event queue is an
accelerator, not the source of truth. Model residency remains driven by the last
**sent** chat, not the last opened chat.

Queued interactive chat work takes precedence over queued background compute
jobs. An already running model operation is not preempted. Download and
task-coordination workers have separate bounded queues; adding workers does not
create extra GPU memory.

## Dictation

The composer has a direct microphone button. Click to speak and the draft
updates progressively with a short processing delay. Click again to finalize the
last words, or press **Send/Enter** to stop capture, finish the last
transcription and send the complete draft once. Cancellation or recognition
failure prevents that pending send. Editing the draft manually ends the speech
session so later recognition cannot overwrite the edit. Initial setup and system
microphone permission are required where applicable. Speech alone never triggers
sending.

**Settings → Enable microphone** shows the microphone in Chat, with a remembered
input-device selector underneath. Advanced speech controls are removed from
Settings; existing server preferences remain compatible through the dictation
API. The default warm period is one minute. Keeping the process ready avoids
repeated model loading, but does not guarantee a fixed latency improvement under
changing machine load. Selecting an input may briefly request permission to
identify microphones; it does not send audio for recognition.

Recognition uses multilingual detection within the recording, original-language
transcription, optional draft context and vocabulary hints. This improves the
available evidence for code-switching without treating the UI language as the
spoken language. Detection operates on speech segments/windows, not a perfect
per-word language classifier. Short borrowed words, names, accents and noisy
audio can still need correction. See [dictation and resources](dictation.md).

## Implementation and maintenance

| Responsibility                             | Location                                                                         |
| ------------------------------------------ | -------------------------------------------------------------------------------- |
| Permission-scoped schema discovery         | `modules/assistant/discovery.py` and `session.py`                                |
| Summary index and committed changes        | `infrastructure/persistence/`, migration `v004_chat_summaries.py`                |
| Durable message deltas                     | `infrastructure/persistence/chat_messages.py`, migration `v005_chat_messages.py` |
| Visible history and in-chat search         | `frontend/src/features/chat/components/ChatHistory.tsx`                          |
| Comparison and applying measurements       | `modules/insights/model_benchmark.py`                                            |
| Persistent speech process and idle release | `runtime/dictation.py`                                                           |
| Locale bootstrap and catalogs              | `frontend/src/shared/i18n/`                                                      |
| Direct microphone control                  | `frontend/src/features/dictation/DictationControl.tsx`                           |

UI translation keys are complete English source strings. Only the selected
catalog is loaded at startup, before feature modules evaluate their labels.
`t()` keeps dynamic values separate; `serverText()` handles known backend
progress templates without rewriting their model names or paths. Unknown
diagnostics retain their original wording. Add new strings through `t()`, update
the source catalog, then apply reviewed translations:

```sh
node scripts/localize-ui.cjs
node scripts/apply-reviewed-translations.cjs path/to/reviewed-translations.json
npm --prefix frontend run localization:check
npm --prefix frontend run test:unit
```

The optional translation helper is a development-only, local draft generator
using the MIT-licensed
[M2M100 418M model](https://huggingface.co/facebook/m2m100_418M), pinned to a
revision in the script. It writes missing-key suggestions under
`artifacts/translation-drafts` and refuses to write into shipped catalogs. It
needs Transformers, PyTorch and the model cache; these translation-time
requirements are not shipped for UI localization. Suggestions require review
before application. Unit checks require complete key coverage and unchanged
placeholders; browser checks cover all 11 locales, narrow layouts, RTL and
selected accessibility checks. The maintenance guide documents backend
extraction, terminology overrides and the review format.

Speech options follow
[faster-whisper's implementation](https://github.com/SYSTRAN/faster-whisper/blob/master/faster_whisper/transcribe.py),
including `multilingual`, `initial_prompt` and `hotwords`. This documents the
capabilities used, not a guarantee of transcription accuracy.
