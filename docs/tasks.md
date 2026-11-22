# Repeatable desktop tasks

[All guides](README.md) · [Home](../README.md)

Tasks is a task launcher as well as a list of pinned tasks and recent results.
Start with a template, choose a project, add a request or explicitly selected
inputs, choose a model when needed, and select **Save and run**. A task can also
be saved without running. Chat messages can be saved as tasks; a completed task
result can become the input to a follow-up task. Saving a chat prompt preserves
its saved generation/context settings and user instructions when the original
request is available, plus referenced documents still present in the selected
project. Skills, shared chat history, MCP permissions and schedules are not
automatically copied; choose task input authorities explicitly.

## Templates and evidence

| Template            | Behavior                                                                                       |
| ------------------- | ---------------------------------------------------------------------------------------------- |
| Write something     | Draft from a request and optional references.                                                  |
| Translate or polish | Preserve meaning, names and numbers while changing language or tone.                           |
| Ask my documents    | Retrieve relevant passages from the selected project documents and request cited answers.      |
| Compare documents   | Produce a comparison draft with source references and explicitly missing fields.               |
| Notes to actions    | Organize notes into decisions, actions and open questions.                                     |
| Prepare a proposal  | Draft scope, deliverables, assumptions and exclusions; missing commitments remain unconfirmed. |
| Review a table      | Calculate deterministic CSV/TSV statistics without an LLM.                                     |
| Review receipts     | Ask a model for a source-linked extraction draft; ambiguous fields should be marked REVIEW.    |
| Recurring report    | Summarize selected documents and connected inputs, optionally on a schedule.                   |
| Run a workflow      | Execute a saved workflow snapshot through the existing automation runner.                      |

Model output is a draft to review. Prompt instructions do not prove that a model
has extracted every value correctly. Document retrieval selects bounded
excerpts, not necessarily the whole document. Receipt OCR, currencies, dates and
numerical comparisons should be checked against the **Open source** links.
Sources are never treated as permission to run tools.

The table template accepts pasted CSV or one explicitly selected CSV/TSV
document. It counts rows, duplicates, missing cells, irregular row lengths and
numeric summaries. Arithmetic uses Decimal with sufficient precision for the
accepted 60-character numbers and 10,000-row bound. Only canonical decimal
notation is counted; currency symbols, thousands separators, decimal commas and
leading-zero identifiers are not guessed. Numeric-looking identifiers can still
be counted, so column meaning matters. This does not edit a spreadsheet or
evaluate formulas.

## Inputs and access

- Documents must belong to the task's project. Upload or select them in **Inputs
  and access**. Originals and source hashes are retained by the Documents
  service.
- Folder access requires a separate explicit grant to an existing folder. It is
  read-only, nonrecursive and restricted to supported document types: at most 25
  files, 1,000 directory entries, 10 MiB per file and 40 MiB per run. Linked
  folders/files are refused; hidden files and common credential filenames are
  excluded. Choose a dedicated input directory, not a drive root or
  generated-output directory. A filename filter cannot identify every secret:
  everything else in this deliberately selected input directory is in scope.
- Personal mail and repository inputs are explicitly selected project
  connections. Their adapters check the grant again at execution. Queries filter
  the allowed inputs; they do not broaden access. Task definitions contain
  connection IDs, not passwords.
- MCP inputs are offered only when the selected model has permission and the
  server declares the tool read-only. The arguments are a small JSON object. Do
  not put credentials in task arguments. The MCP adapter rechecks permissions at
  execution; metadata from an external server remains a declaration, not an
  operating-system sandbox.
- Local models keep inference local. Choosing an API model sends the selected
  inputs to that provider and may incur its usage charges.

Completed runs retain the exact acquired text, source references, task settings
and model/workflow snapshot used. These records can therefore contain private
source content. They remain in the project's ordinary data and backups; there is
no separate encryption feature for task output.

## Schedules

Scheduling is off by default. Enable an interval, a daily local time with an
IANA time zone, or a folder-change trigger. Servus must be open; this is not an
always-running Windows service or Linux daemon.

The scheduler checks every five seconds. Folder content is checked about every
30 seconds, and changes must remain stable for at least ten seconds before
dispatch. The first scan establishes a baseline and does not run the task.
Subfolders, including generated output folders, are not watched.

Daily schedules use the first occurrence of a repeated local hour during the
autumn clock change. A nonexistent spring time moves forward across the
clock-change gap. After reopening, an overdue schedule coalesces to at most one
occurrence, then schedules the next future time. There is no backlog replay.
Overlapping occurrences are skipped when the previous run is still active. Pause
the schedule from the task card, or edit its schedule settings. Restored backups
disable schedules and input grants until explicitly re-enabled.

Each occurrence is claimed durably before dispatch. Interrupted external work is
never silently replayed. A scheduling failure is shown on the task; it is not a
promise that a remote operation did not occur.

## Results, cancellation and retry

The result view shows progress, cancellation, useful failures, source
references, copying and TXT/Markdown/DOCX/PDF exports. Compare two completed
runs side by side. PDF export is limited to characters supported by the bundled
font; use DOCX/TXT/Markdown for unsupported scripts.

Retrying a failed or stopped text/table task uses its original saved definition
and already-acquired inputs, rather than silently retrieving a changed mailbox
or folder. If acquisition had not completed, that unfinished read may run again.
Unknown external outcomes block retry. Workflow runs must be resumed in
Automation so its completed step checkpoints can be respected. A new manual run
deliberately reads current inputs.

Removing a saved task stops its schedule and removes it from the saved list;
past run records remain in project history. Permanent project deletion removes
these records and project files through the project deletion service. Shared
model weights are unaffected.

## Engineering contracts

`Tasks(store, jobs, text_engine, documents, automations)` exposes typed task
definition CRUD, execution, run history, cancellation/retry and export.
`task_router(tasks)` is the thin HTTP adapter. The composition root calls
`start_scheduler()` after recovery and `close()` on shutdown.

- Definitions and runs are `task` and `task_run` catalogue records, mirrored
  under `<project>/tasks/task-<id>.json` and `task_run-<id>.json`. Input grants
  are `task_source`; occurrence claims are `task_occurrence`.
- A dedicated `task` coordinator job lane prevents a task waiting for inference
  or a workflow from occupying the worker that its child requires. Child jobs
  retain their parent ID and cancellation cascades through the existing Jobs
  service.
- Additional input adapters register in `tasks.input_sources[kind]`. Contract:
  `(config, project_id, job_context) -> {text, sources}`. Adapters must enforce
  project scope and grants, bound results, support cancellation, and avoid
  returning secrets. The task limits acquired prompt content and saves the input
  snapshot before inference.
- `Documents.retrieve(project_id, query, document_ids=..., max_chars=...)`
  supplies cited excerpts. Folder inputs import through the same
  extraction/indexing service, with content-hash reuse for unchanged files.
- Task definitions and run snapshots do not grant an LLM arbitrary shell access.
  The workflow template uses existing configured workflow permissions and
  project binding.
- `GET /api/tasks/runs` returns compact previews. `GET /api/tasks/runs/{id}`
  retrieves a full run only when opened. UI changes use the existing SSE
  catalogue notifications rather than an idle polling loop.

Focused validation lives in `tests/integration/test_tasks.py`: immutable
snapshots, retained citations, exact arithmetic, cancellation, explicit retry
inputs, durable schedule claims, clock changes, folder watch debounce and
project access, HTTP previews and exports. Tests use fixture model responses,
never real accounts or paid inference.

Current limits: one computer/user; no organization accounts, remote scheduling
service, email sending, automatic financial reconciliation, universal native-app
control or guarantee of model answer accuracy. Folder inputs are snapshots, not
a bidirectional synchronization engine. Full chat memory is not copied when
saving one prompt as a task; deliberately add the required references or
instructions.

## Code and personal mail connections

Code imports copy up to 500 supported UTF-8 source files into a project-owned
workspace, with a 512 KiB import limit per file and 32 MiB total. Common
generated folders, linked paths and sensitive filenames are excluded. A proposed
edit contains an explicit diff and expected content hashes; applying or undoing
it checks every file before switching to a new immutable workspace snapshot. A
concurrent edit or unexpected empty-file creation rejects the entire operation.
Preview text is limited to 2 MiB. The original checkout is never changed.
Testing code uses the existing container workspace and requires Docker/Podman
setup.

Task code inputs read the project copy, with per-file source hashes and links to
the precise saved snapshot. They continue to work when the original checkout is
disconnected. Git status/diff reads are a separate explicitly connected original
folder. Reconnect verifies the chosen folder and never replaces the project
copy. Git is optional, external helpers/hooks/custom filters are not run, output
is bounded to 128 KiB, and only supported non-sensitive tracked paths are
inspected. Checkouts with custom Git filters or linked-worktree metadata must be
inspected outside this viewer.

Personal IMAP connections use TLS to a public mail server, read-only folder
selection and `BODY.PEEK`; they do not mark messages read, send, move, delete or
expunge them. At most 20 recent message previews are acquired, each capped at 64
KiB, with a 2 MiB session response budget and a one-minute overall read
deadline. Cancellation closes the socket. The task retains message UID,
folder/date locator, bounded text and a content hash. A bounded raw message
prefix can include attachment bytes, but attachment files are not extracted,
saved or exposed to the model. Full mailbox history is not imported. Use a
narrower mail folder when the server's UID listing exceeds the response bound.

Passwords are stored in the operating system's supported credential store or
memory for the session, never in catalogue definitions or task snapshots.
Removing a connection removes its saved credential; permanent project deletion
stops if the credential store is locked rather than leaving an orphan
credential. Restored connections require fresh credentials. These connections
are personal desktop integrations, not enterprise account management or an email
client replacement.
