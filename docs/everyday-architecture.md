# Everyday features: ownership and recovery

[All guides](README.md) · [Home](../README.md)

The composition root owns `Documents`, `Tasks`, `Connections`, `Repositories`
and their lifecycle. Feature routes validate typed requests and call those
services. Assistant/MCP adapters call the same services, preserving project,
model and workspace permissions. UI navigation types are shared, and each new
feature owns its UI/API contracts and styles.

| Module       | Owns                                                              | Reuses                                                                |
| ------------ | ----------------------------------------------------------------- | --------------------------------------------------------------------- |
| Documents    | Source metadata, bounded extraction, chunk citations              | Project folders, maintenance jobs, derived SQLite text index          |
| Tasks        | Definitions, immutable run snapshots, schedules and folder grants | Documents, model router, existing automation, durable jobs            |
| Connections  | Personal mailbox definitions and scoped input adapters            | Secure credential vault, bounded TLS IMAP client, MCP grants          |
| Repositories | Project code-copy metadata and reviewable patches                 | Saved sandbox snapshots, conflict hashes, existing isolated execution |
| Runtime      | Speech/model processes and queue scheduling                       | Cancellation, crash recovery, existing private process protocol       |

## Data and queues

Project deletion owns document/task/run/source/repository/patch/connection
records and all project files. Model weights stay in the shared model library.
Backups include portable definitions and artifacts; credentials and installation
identities are excluded. Restore disables schedules, input grants and execution
authority, rebinds sandbox ownership and rewrites known metadata paths. Text
indices are derived from portable records rather than independent authoritative
data.

Task coordination has its own limited lane so waiting for model, document or
workflow jobs cannot exhaust those workers. Downloads remain independent from
compute. Queued interactive text jobs precede queued background compute; a
running inference/training call is not preempted. The model worker remains a
separate supervised process. Cancellation propagates to child jobs, and an
interrupted external effect is not blindly retried.

Schedules claim durable occurrence identities before dispatch, prevent
overlapping runs and record failures. They run only while the backend is open.
Restoring or retrying work never silently enables external access. Run inputs
are captured for reviewable retries; starting a new run reads current authorized
inputs.

## Chat performance

Schema v5 adds per-chat epochs, message revisions, ordered message rows and an
active-message partial index. The full JSON record remains portable and
authoritative. Streaming updates patch the changed message in SQLite, update its
small summary, and notify subscribers after commit. HTTP delta responses
transfer changed messages only. Portable chat files are flushed on terminal
updates; recovery reconciles interrupted jobs from the durable database.

This removes repeated Python parsing/hashing and full-history network transfers.
SQLite still rewrites the full JSON record internally for a patch; this is not a
claim of constant-time storage writes. Histories above 80 messages render a
measured virtual window with search/jump controls. Smaller chats use ordinary
rendering.

GGUF requests explicitly retain prompt caching and report cached/processed
tokens when the runner supplies them. Benchmarks distinguish a short reply, a
bounded document prompt and simulated tool selection. Cold/warm repeat
measurements and actual input-token counts describe that workload; allocating a
large context is not proof of speed or quality across the entire window.

## Speech

Live dictation uses transient authenticated HTTP sessions, ordered PCM chunks
and a bounded rolling buffer. One recognition request runs at a time. Stable
prefixes and partial text are merged into the existing draft; a manual edit
cancels ownership of the speech tail. Sending awaits the session's final result
after stopping capture, then submits that exact draft once. Cancellation,
failure or navigation cancels the pending send. Device selection is a local UI
preference; unavailable selected inputs fail explicitly. Audio is not retained
in project files. Optional commands and vocabulary remain API preferences;
Settings exposes only microphone enablement and device selection. See
[dictation](dictation.md) for limits and measured evidence.
