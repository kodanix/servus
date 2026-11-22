# Architecture

[All guides](README.md) · [Home](../README.md)

Servus is a local modular monolith: a Python application serves a React
interface on loopback, owns application state, and supervises a separate model
process. Downloads have their own queue. Modules group behavior by feature
rather than by UI screen or framework.

The [README architecture diagram](../README.md#architecture) shows the runtime
flow. These are ownership boundaries inside one application, not separately
deployed services.

Context admission has a pure budget-search policy, metadata/native-estimator
adapters and enforced runtime settings. Workflow environments bind feature
services to an owned project and code workspace. See
[automatic context](automatic-context.md) and
[private environments and future adapters](automation-environments.md).

`modules/chat/residency.py` owns the selection from the latest **sent** chat. It
coalesces requests under the scheduler lock, waits for model-using job lanes to
drain and prepares weights through the existing isolated worker's `load`
command. A shared allocation fingerprint permits reuse across chats without
combining their context. Completion listeners reconcile a selection after
temporary inference tasks; they never replay those tasks. Manual unload/reset
suspends selection, failure stops automatic preparation, and opening chats or
changing unsent settings does not activate a model.

Committed record notifications drive browser invalidation. Chat summaries live
in a transactional SQLite index; selected histories use bounded revision caches
and message deltas. Assistant tool discovery is scoped to existing permissions.
Speech workers have a separately configurable idle lifetime. See
[performance and localization](performance-localization.md) for ownership,
limits and maintenance.

<details>
<summary>On this page</summary>

- [Source ownership](#source-ownership)
- [Dependency rules](#dependency-rules)
- [A feature's files](#a-features-files)
- [Contracts](#contracts)
- [Persistence and recovery](#persistence-and-recovery)
- [Work scheduling and model execution](#work-scheduling-and-model-execution)
- [Assistant and MCP](#assistant-and-mcp)
- [Local boundary and compatibility](#local-boundary-and-compatibility)
- [Verification and changes](#verification-and-changes)
- [Optional execution adapters in 0.14](#optional-execution-adapters-in-014)

</details>

## Source ownership

| Location                         | Responsibility                                                                           |
| -------------------------------- | ---------------------------------------------------------------------------------------- |
| `src/servus/app/`                | Application composition, HTTP boundary, route registration and lifetime                  |
| `src/servus/core/`               | Configuration, shared response contracts, IDs and small common definitions               |
| `src/servus/modules/chat/`       | Conversations, context sharing, profiles and chat settings                               |
| `src/servus/modules/projects/`   | Project lifecycle, ownership, archive/restore and deletion                               |
| `src/servus/modules/images/`     | Generation orchestration, compatibility rules and output organization                    |
| `src/servus/modules/models/`     | Image/text imports, labels, collections and cached model database                        |
| `src/servus/modules/training/`   | Datasets, captions and training run orchestration                                        |
| `src/servus/modules/automation/` | Workflow validation, preview, node execution and run history                             |
| `src/servus/modules/assistant/`  | Model decisions, tool registration, auditing and deletion approvals                      |
| `src/servus/modules/extensions/` | Skills, outgoing MCP connections and tool permissions                                    |
| `src/servus/modules/insights/`   | Storage usage, hardware guidance and measured benchmarks                                 |
| `src/servus/modules/workspace/`  | Backups, restoration and checked model-library relocation                                |
| `src/servus/runtime/`            | Job lanes, worker supervision, engine adapters and retry behavior                        |
| `src/servus/infrastructure/`     | SQLite/file persistence, atomic filesystem operations, downloads and desktop integration |
| `frontend/src/app/`              | Application shell, navigation and feature composition                                    |
| `frontend/src/features/`         | Feature screens, controllers, actions and view components                                |
| `frontend/src/shared/`           | Reusable UI, transport contracts, interaction hooks and browser utilities                |
| `frontend/src/styles/`           | Shared theme, application layout and responsive rules                                    |

Runtime data remains separate from source. `data/`, `Projects/`, model weights
and `artifacts/` stay ignored by Git. Existing `/api/text` URLs, browser
preference keys and portable record formats remain compatible even though the UI
and frontend feature are named Chat.

## Dependency rules

- `core` cannot import application composition, feature modules, runtime or
  infrastructure.
- Feature modules cannot import `app`. The composition root connects
  dependencies.
- Feature services, repositories and policies do not import FastAPI or
  Starlette. HTTP adapters translate requests and responses.
- Raw catalogue SQL belongs to persistence infrastructure. Features express
  record/file changes through the store transaction API and repositories.
- Frontend `shared` cannot import feature or application code. Features cannot
  import application composition; navigation contracts belong below the shell.
- Cross-feature use goes through a public service or a small contract. Do not
  call another feature's private helper.
- Reuse a business policy where the meaning is the same. Similar-looking UI or
  filesystem operations with different ownership rules need separate behavior.

`scripts/check-architecture.py` statically checks the principal dependency
boundaries and frontend relative imports. It does not claim to prove all
behavior correct; integration and browser tests cover the contracts between
those boundaries.

## A feature's files

Project templates are defined once in `modules/projects/templates.py`; the
shared template IDs live in `core/project_templates.py`. The catalogue endpoint
drives the picker, overview and labels. HTTP and assistant/MCP creation use the
same project service/repository, so folders, briefs and metadata follow the same
persistence path. `ProjectShell` owns project-local section selection and
composes the overview, image studio and existing code workspace. A template
describes intent and initial organization; it does not imply an execution
adapter exists for that task.

A backend feature typically uses `routes.py`, `schemas.py` and `service.py`. Add
a repository for feature persistence, a policy module for reusable rules, and
dedicated files for substantial workflows such as project deletion. Do not
create empty layers or a base class for every service.

Routes parse transport input and call an application operation. Services
coordinate validation, repositories and scheduled work. Policies express rules
such as project availability or compatible model/LoRA combinations. Repositories
own the relationship between a feature's records and portable files.
Infrastructure owns SQL, durable intents and low-level operations.

Frontend pages compose focused components. Controllers/hooks own feature state
and effects; API helpers own transport calls. View components receive typed data
and actions. Transient form state remains local. Shared job/runtime
subscriptions coordinate repeated reads; feature-specific drafts and mutation
ordering remain with the feature.

Keep one primary responsibility per file. Prefer named operations, typed
boundaries and small pure transformations. Split by responsibility rather than a
fixed line-count limit. Comments explain constraints and invariants, not the
syntax below them.

## Contracts

`servus.core.contracts` defines the principal HTTP response schemas. They
describe the wire format, not the catalogue's storage schema. Extensible
metadata and optional legacy image fields remain supported.

`python scripts/generate-api-types.py` generates
`frontend/src/shared/api/generated.ts` from those definitions without starting
the application or opening user data. `--check` fails when the committed source
types drift. Generated transport types can be normalized into feature view
models; UI defaults should be explicit at that boundary.

Request validation and domain validation serve different purposes: a valid
request shape can still refer to an archived project, incompatible adapter or
missing model. Application policies enforce those conditions for HTTP, tools,
workflows and retries.

## Persistence and recovery

SQLite is the catalogue. Projects, chats, workflows and extension definitions
also have human-readable files. A project owns its outputs, datasets and runs;
installed models belong to the shared library or are explicitly referenced in
place.

Database record changes and pending file-write/move/delete intents commit
together. Files are then materialized using atomic replacement or checked
cleanup. Startup replays pending intents. This coordinates recovery across
process interruption; SQLite and the filesystem are not one physical
transaction.

Ordered, versioned migration files upgrade the catalogue after creating a
backup. Schema v4 adds chat summaries, search and maintenance triggers; v3 gives
profile deletion its own checked cleanup scope. Image cleanup remains restricted
to owned PNG/JSON outputs. Nested transaction failures mark the whole
transaction for rollback, and replay decisions stay under the store lock. Change
notifications publish only after the outer transaction commits.

Project read/modify/write operations retain SQLite transaction locking across
processes. Image output persistence retains PNG metadata, JSON sidecars and
catalogue updates. Permanent deletion validates identity, ownership, active work
and linked paths. Project deletion preserves registered model files; image
deletion removes only the selected PNG/JSON pairs and updates dependent
metadata.

Backups, restore and model relocation retain their existing checksums,
destination checks and maintenance exclusion. Restore creates a separate
workspace rather than overwriting the active one. See
[operations](operations.md) and [bulk actions](bulk-actions.md) for user-facing
behavior and failure recovery.

## Work scheduling and model execution

The everyday desktop features have their own
[ownership and recovery guide](everyday-architecture.md): documents, saved
tasks, explicit personal connections, project code copies, live speech and
durable chat deltas. They reuse Store transactions, Jobs, model routing and
sandbox snapshots rather than adding parallel persistence or execution stacks.

The download lane is independent of the serialized compute lane. Assistant
coordination and storage maintenance use their own lanes. Saved job inputs
support explicit retry; interrupted work is never silently rerun. Cancellation
preserves completed outputs and partial chat text according to the operation.

The supervised child process owns loaded weights and engine execution. Worker
failures can be recovered without restarting the UI server. Keep the IPC surface
limited to trusted application commands. New engines must support
cancellation/progress semantics and avoid importing heavyweight model code
during ordinary HTTP inspection.

The current engines use installed Diffusers/Transformers/PEFT libraries. Remote
model Python code and arbitrary custom pipelines are not executed. A catalog
task label does not imply that Servus has an execution engine for that task.

## Assistant and MCP

HTTP, the local assistant and incoming MCP reach the same feature operations.
The tool boundary owns source/model permissions, auditing, idempotency and
human-only deletion approval. Assistant configuration can intentionally apply to
the next reply while the current turn is running; that exception must remain
explicit in the chat service and use the same durable persistence.

Incoming MCP remains a separately enabled, authenticated local transport.
Outgoing extension connections remain separately configured and assigned to
models. Source organization does not widen tool permissions. See
[assistant](assistant.md), [MCP](mcp.md) and [extensions](extensions.md).

## Local boundary and compatibility

The server binds to `127.0.0.1`. Host, Origin and client-header checks protect
browser mutations. These controls support a trusted single-user desktop
workspace, not public multi-user hosting. Keep tokens out of persisted retry
inputs and logs.

`python -m servus` and `from servus.app import create_app` remain public entry
points. Internal Python import paths now follow the feature packages.
Development scripts and test fixtures must use those canonical paths instead of
compatibility aliases for obsolete modules.

## Verification and changes

Run `powershell -ExecutionPolicy Bypass -File scripts/check.ps1` from the
repository. It checks Python lint, architecture boundaries, generated contracts,
backend tests, frontend resource tests, the TypeScript/Vite build and isolated
Playwright journeys. `-SkipBrowser` is available for a shorter backend/build
iteration.

Use unit tests for pure policies, integration tests for persistence,
transactions and service boundaries, and browser tests for user journeys. Use
temporary/isolated workspaces for destructive cases. Tests must never depend on
the user's installed model library or delete user projects.

When adding behavior, identify its owning feature, implement the application
operation once, expose it through the required adapters, and add tests for
observable outcomes. Update the corresponding user guide when behavior changes.
Preserve existing transport/storage contracts or provide an explicit migration.

## Optional execution adapters in 0.14

`runtime/model_router.py` selects the local process adapter or an explicit
provider connection. HTTP streaming and secure key storage live under
`infrastructure/providers` and `infrastructure/secrets`. Workspace lifecycle
owns project snapshots under `modules/sandboxes`; validated container CLI calls
and supervisors live under `infrastructure/containers`.

`modules/assistant/session.py` is the bounded loop shared by Chat and saved
agents. Tool dispatch has its own coordinator lane so blocked external tools do
not hold inference. `app/feature_bindings.py` wires agents, workspaces and
portable workflow preparation to shared services. Imports are declarative and
inactive until configured; retries use durable node checkpoints and refuse
uncertain external effects. Backup authority serializers exclude credentials and
restore fresh workspace ownership. Known metadata mirrors are rewritten while
user artifacts remain byte-identical.
