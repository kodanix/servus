# Activity, recovery and storage

[All guides](README.md) · [Home](../README.md)

Servus includes local runtime controls and workspace maintenance. Activity is
archived from the main navigation; open it through Insights > Workspace tools >
Archived pages. Everything remains local; no hosted service or account is
required.

## Everyday controls

- **Archived Activity** shows up to 300 recent tasks, including internal
  assistant subtasks. Filter by status or downloads, inspect saved inputs, stop
  work, retry a failed/stopped task, and open its result.
- Downloads/imports have a separate single-worker queue. Compute remains
  serialized to avoid competing model allocations. The assistant coordinator has
  its own queue; storage maintenance runs on a fourth lane.
- Opening a chat or changing its model selects the one local model to keep
  ready. Active compute/assistant/workflow work finishes before a deferred
  selection loads, and quick selections collapse to the latest chat. Chats
  sharing the same model/allocation reuse it. Manual unload/reset suspends
  preparation until another explicit chat interaction; API chats do not invoke
  their provider just by opening.
- **Model memory**, in Chat and Insights > Workspace tools, reports the loaded
  model, process RAM and sampled GPU allocation. RAM includes the whole worker;
  GPU allocation is not an exclusive measurement of model weights. **When idle →
  Keep loaded (default)** keeps the current model ready between messages while
  Servus is running, including gaps longer than five minutes. It continues to
  occupy RAM/VRAM. You can instead choose **Unload after** 1, 5, 15, 30 or 60
  minutes; the next message then reloads it. **Unload now** manually releases an
  idle worker. **Reset worker** stops even a stuck task; the next request
  creates a fresh process. Switching models, changing allocation settings, image
  generation/training, benchmarks, errors or closing Servus can still unload or
  replace the model. The llama.cpp runner's separate sleep timer is explicitly
  disabled; only Servus's chosen idle policy applies.
- **Chat → Model profiles** saves model, instructions, sampling/context
  settings, Assistant mode and selected skills/MCP tools. Applying a profile
  copies its settings into a chat. Existing global extension
  assignments/allowlists remain the ceiling: a profile cannot enable a disabled
  extension or grant an unassigned tool. Deleting a profile requires its exact
  name and does not alter existing chats.
- Each message has **Branch from here** and **Edit & retry** or **Regenerate in
  a branch**. Originals stay intact. Retrying/regenerating produces a normal
  chat reply with Assistant mode off so past tool mutations are not replayed.
  **Duplicate conversation** copies messages and settings with fresh message
  IDs, preserving only explicitly selected context links.

## Measured performance

**Insights → Hardware → Model benchmark** runs a fixed, short prompt against an
installed text model. It records the exact model/revision, context limit, token
cap, cold/warm state and hardware information. It does not create a chat or call
tools.

- Load time measures the engine load call. A cold run also starts a new process,
  whose startup overhead is not counted in model load time.
- First-token latency starts after model loading and input tokenization, and
  includes prompt processing. It measures the first generated token, not the
  first printable text chunk.
- Tokens/second includes prompt processing. Decode tokens/second excludes the
  first token and its latency.
- Worker RAM peak is sampled every 0.5 seconds and can miss brief peaks. GPU
  peak is the PyTorch allocator's peak allocation for the operation, not total
  device memory used by all programs.
- Context is the permitted window; this small fixed prompt does not fill the
  window. Results are measurements for this workload, not a guarantee for longer
  prompts, other settings or image/training tasks. The separate PC compute index
  uses measured fixed workloads without a score ceiling; capacity advice remains
  an estimate.

## Retry and restart behavior

New imports, image jobs, text replies, training runs, automation runs and
benchmarks save versioned retry descriptors. Startup marks unfinished jobs as
interrupted; it never silently replays work. Activity offers explicit retry when
inputs are available. Old jobs without descriptors must be started again from
their page.

Hub imports pin their resolved revision and resume existing `.part` downloads
where the server supports it. Access tokens are never stored in descriptors;
private imports can request the token again. Chat retries use the saved
prompt/context and generation settings in a new branch. Workflow retries keep
their saved graph and selected model IDs. Training retries start a fresh run
with the saved configuration; a changed dataset is rejected instead of silently
substituting it. Mid-step training continuation and exact mid-token resumption
are not supported.

Retries can create additional images or training outputs; prior completed files
are retained. External MCP mutations are never automatically retried by this
facility. Backup/restore/move tasks expose their outcomes but do not blindly
replay filesystem maintenance.

## Backups and restoration

**Insights > Workspace tools**, under **Back up your workspace**, creates ZIP
backups in an existing folder outside the active library. The archive contains
catalogue records, project files and images, chats, profiles, benchmarks,
workflows and human-readable extension definitions. Model weights are optional
and off by default. Training files inside projects remain included even in a
lightweight backup. OS-managed environment secrets and separately installed MCP
server software are not bundled.

Each file is SHA-256 hashed, the completed ZIP is read back and verified, and
only then is the `.partial` archive renamed. Creation checks free space and
detects files changed during copying. Backups contain private conversations and
settings; store them accordingly.

Restore selects a **new, nonexistent folder**. It validates archive paths and
hashes, extracts files, rebuilds the catalogue, and rebases workspace paths. It
never merges with or overwrites the running workspace. A lightweight restore
references original model locations; a full restore includes weights.
`Start-Restored-Servus.cmd` uses this installed Python/app to serve the restored
workspace on **127.0.0.1:7867**. The original workspace remains on its original
port. An interrupted restore keeps its uniquely named `.restoring-*` folder for
inspection; it is not published as the final workspace.

Storage maintenance requires idle jobs/extension calls, unloads the model, and
temporarily rejects editing and MCP actions. It can be stopped from the task
banner or archived Activity. External applications should not edit the source
files during a backup or move.

## Model library relocation

Review the destination, file count, bytes and free space before starting **Copy,
verify and switch**. Managed image/text model roots are copied with checksums.
Catalogue paths and future import roots switch only after verification succeeds.
Locally imported external model folders remain referenced in place.

The original managed files remain until **Delete old copies** is explicitly
confirmed with `DELETE OLD COPIES`. Cleanup verifies source/replacement hashes
again, rejects links and changed files, and removes only manifest-listed
original files plus empty directories. Additional user files are retained. A
failed/cancelled copy keeps originals active and may leave an unregistered
partial destination; choose a new destination after inspecting it.

## Engineering

`runtime/supervisor.py` supervises one lazy `multiprocessing` spawn process with
a private command/event pipe. Text, image and training inference execute there.
Progress, streamed text and training metrics return to the parent; catalogue
state remains in SQLite. Cooperative cancellation has a three-second grace
period before the disposable worker is terminated. Non-training model calls have
a 30-minute ceiling; training can run longer and remains force-stoppable. No
arbitrary code or importable function name is accepted from HTTP as a worker
command.

`infrastructure/persistence/migrations` owns an ordered catalogue schema
version. Existing catalogues receive a SQLite backup under
`data/upgrade-backups/` before upgrading; newer versions are rejected rather
than downgraded. SQLite records and file-write/move/delete intents commit in one
transaction. Image deletion uses exact PNG/JSON cleanup intents introduced in
schema v2. File mirrors use atomic replacement and pending intents replay on
startup. Project read/modify/write operations use database transactions across
processes. This coordinates persistence across crashes; it is not a claim that
SQLite and the filesystem share a single atomic transaction or that failed disks
can be repaired without a backup.

Source: `runtime/` for scheduling and process isolation,
`infrastructure/persistence/` for transactions/recovery, `modules/workspace/`
for backups and relocation, `modules/chat/profiles.py` for profiles, and
`frontend/src/features/workspace/` for the controls. See
[Architecture](architecture.md) for ownership and dependency rules.

The process and persistence design follows the official
[Python multiprocessing](https://docs.python.org/3/library/multiprocessing.html)
and [SQLite backup/transaction](https://docs.python.org/3/library/sqlite3.html)
documentation.
