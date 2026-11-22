# Workflow package schemas

These checked-in JSON Schemas describe Servus's initial portable format. They are documentation for tools and authors; Servus uses the matching Pydantic models and additional graph/archive checks. Import never fetches a schema URL from a package.

- `servus-workflow-package.v1.schema.json`: public manifest, logical references, readable definitions and inline lock.
- `servus-workflow-lock.v1.schema.json`: the same lock used inline and in `workflow.lock.json`.
- `servus-workflow-graph.v2.schema.json`: the executable graph after private local bindings are resolved. Accepts the existing graph v1 and graph v2. Node version is independently fixed to 1.

Package format 1, graph schema 1/2, node version 1 and lock version 1 are distinct. Unknown required versions are rejected. Optional namespaced `metadata` (for example `example.notes`) is retained as inert data.

## Share and import

In **Automation → Export**, choose readable JSON or an inspectable `.servusflow` ZIP. Both contain the same locked model requirements. The export includes prompts, instructions and settings, so review their contents before sharing. API keys, connection identities, permissions, machine paths, local project/model IDs and chat/run history have no export fields. A separate legacy JSON option remains for old installations; it retains local IDs and is not portable.

In **Automation → Import**, select the file and review model sources, revisions, declared licenses, download sizes, included definitions and files. Choose the destination project, API connection and any manually installed model/workspace. **Import only** saves setup progress; **Prepare and import** uses the normal download services for missing pinned models and LoRAs. Preparation can be stopped and resumed from Recent imports. Completed shared model downloads remain installed. Neither action runs the workflow. Open the prepared graph, configure imported inactive agents/skills and preview before Run.

The original source package remains downloadable from the import panel, including bundled files and its exact source lock. Exporting an unchanged imported workflow preserves it. Editing a workflow that contains attached files or inert environment/MCP definitions currently requires either exporting its original source or duplicating the graph as a new recipe; Servus reports this explicitly instead of silently dropping those attachments.

## Identity and locks

Hugging Face downloads require a repository and full immutable commit hash. LoRA requirements also need an exact `.safetensors` filename. No branch/tag is resolved when running a graph. Optional declared SHA-256/file inventories are checked against installed bytes during preparation. Export only reports verified known revision metadata; local imports and legacy single checkpoints with unpinned auxiliary configuration become explicit manual bindings.

An exact source requirement cannot be satisfied by a merely similarly named model or a different revision. Requirements with `source.type: binding` intentionally depend on the recipient choosing an appropriate installed model; a source lock does not claim identical output or environment reproducibility for such bindings. API requirements contain the remote model name and require a locally configured connection. Connection credentials and endpoint configuration remain private.

An unlocked recipe may omit its lock. This first implementation still requires immutable Hugging Face references; preparation validates and locks them. Updating a revision requires editing/importing an explicitly changed recipe. There is no automatic latest-version resolver.

## Bundles and definitions

The initial ZIP layout is deliberately small:

```text
manifest.json          # graph and readable agent/skill/MCP/environment definitions inline
workflow.lock.json     # exact copy of the manifest lock
files/...              # optional inventoried code/sample data
```

Limits: 16 MiB uploaded, 2 MiB per JSON document, 4 MiB per static file, 32 MiB expanded, 302 entries, compression ratio at most 200, bounded JSON depth. Regular files only. Traversal, links, devices, Windows reserved names, alternate streams, case collisions, duplicate JSON fields, nested/encrypted archives and unlisted bytes are rejected. Inventory size and SHA-256 are checked. Bundles are parsed without extracting files over projects. The asset bytes remain part of the saved package; this release does not automatically copy them into a workspace or execute import hooks. Weight bundling is not supported.

Agents export allowlisted instructions, a logical model requirement, skill references, requested tool names and bounded run limits. Imported agents and skills are created inactive. Tool/MCP grants are cleared and workspaces need local configuration. Agent steps use the existing bounded assistant executor. MCP/environment definitions remain readable inert package records; they do not create host processes, enable servers or build arbitrary images. Package commands never run in the Servus process.

## Execution and recovery

Preparation runs in its own coordinator lane and uses child download jobs. A graph coordinator dispatches local inference, API inference and workspace execution to compute, provider and container lanes. Waiting for these jobs never reserves their executor lane. Metadata steps execute in the coordinator. Agent execution reuses the existing assistant loop, which dispatches its own children.

Graph v1 keeps its single-root behavior. Graph v2 accepts multiple validated roots and explicit typed port names. The current port types are `models`, `prompts` and `images`; workspace results retain file inventories as run artifacts. There are no cycles, schedules, dynamic download nodes or arbitrary custom node execution. Limits remain 20 nodes, 40 edges, 40 image/text outputs and 80 saved text files per run.

Each node records its input hash, attempt, child job, result checkpoint and timestamps. Run history's **Retry unfinished steps** keeps completed node outputs and retries only unfinished work. Partial text artifacts use separate attempt folders. An unknown provider/container outcome and a partially executed agent are not replayed: review external results and start a deliberate new run if needed. A restart never auto-runs imported code or retries an uncertain external action.

## API

All routes use Servus's normal local API request protections:

| Method | Path | Action |
| --- | --- | --- |
| POST | `/api/automation-packages/preview` | Validate base64 upload and save an inert setup record; old graph JSON remains readable |
| GET | `/api/automation-packages` | Recent setup records and resolved requirement states |
| GET | `/api/automation-packages/{id}` | Current setup progress |
| POST | `/api/automation-packages/{id}/prepare` | Apply private `bindings`, optionally `download_missing`; never execute graph |
| POST | `/api/automation-packages/{id}/cancel` | Stop preparation and owned child downloads |
| GET | `/api/automation-packages/{id}/source` | Original inspectable bundle, with source lock/files |
| POST | `/api/automation-packages/export` | Export `{workflow, workflow_id?, bundle?}` |
| POST | `/api/automations/runs/{id}/resume` | Explicitly retry safe unfinished steps |

See [runnable examples](../examples/workflows/README.md). Tests use temporary catalogues and fake download/provider/container adapters; they never make paid calls or download weights.

## Private environments and context controls (0.18)

Graphs may declare `dedicated_environment: true`. Local environment bindings are not part of exported graphs; importing creates a private workspace. Legacy graphs remain readable. Text and agent definitions can carry `context_mode`, `context_window`, `context_limit`, `memory_reserve_mb` and `auto_compact`. See [environment ownership](../docs/automation-environments.md) and [automatic context](../docs/automatic-context.md).
