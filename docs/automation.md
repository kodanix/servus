# Automations

[All guides](README.md) · [Home](../README.md)

An automation runs a few steps one after another, for example: take ten ideas,
write a text for each, and save every text as a file.

Open **More → Automations** and press one of the ready-made tiles, such as
**Write and save**, **Many pictures at once** or **Organize my models**. Or press
**Start empty** and add your own steps. Then press **Start**. Your automations
are listed below the tiles, and **…** next to one opens it, copies it, saves it as
a file or deletes it.

**Organize my models** looks like this:

`Model library → Auto-label → Group models`

Select a step to edit its settings. Drag steps to arrange them. Connect the
orange output dot to a blue input dot, or select a step and use **Connect to →
Connect step** in the inspector. Select an arrow and press Delete to remove it;
the inspector also provides explicit disconnect buttons. New compatible steps
connect to the selected step automatically. Branches and merges are supported;
loops are rejected.

**Save** keeps a workflow on disk. Unsaved edits are kept as one browser draft.
Use **Preview & run** to see the number of models affected and images generated
before starting. Previews read local model metadata but do not change the
library or generate images. A run uses its own saved snapshot, so editing a
workflow afterward cannot change that run. Use **Run history** to inspect steps,
images and storage locations, stop active runs, copy a prior workflow or open
its project.

<details>
<summary>On this page</summary>

- [Steps](#steps)
- [Automatic model organization](#automatic-model-organization)
- [Storage and portability](#storage-and-portability)
- [Beta scope](#beta-scope)
- [Assistant building blocks](#assistant-building-blocks)
- [Next integration improvements](#next-integration-improvements)
- [Text workflows and editor controls (0.11.0)](#text-workflows-and-editor-controls-0110)

</details>

## Steps

| Step              | Input → output   | Behavior                                                                          |
| ----------------- | ---------------- | --------------------------------------------------------------------------------- |
| Model library     | Start → models   | All installed models, or a selected subset. Model IDs are captured when queued.   |
| Filter models     | Models → models  | Combine architecture, type, source and exact label filters.                       |
| Auto-label        | Models → models  | Re-read bounded local metadata and preserve custom labels.                        |
| Group models      | Models → models  | Choose architecture, type, style and/or source collections.                       |
| Add labels        | Models → models  | Add custom labels without replacing existing ones.                                |
| Add to collection | Models → models  | Add a named custom collection.                                                    |
| Prompt list       | Start → prompts  | One prompt per line. Repeated prompts generate separate images.                   |
| Generate images   | Prompts → images | Choose a project, base model, image count, quality, shape and optional LoRA/seed. |
| Favorite images   | Images → images  | Add or remove favorites for incoming images.                                      |

The **Generate a batch** template connects prompts, generation and favorites.
Every image is saved in the selected project's normal `outputs/` folder. Its
JSON sidecar and PNG metadata include the workflow ID, run ID and generation
step ID. A supplied seed increments between prompts, accounting for the
images-per-prompt setting. Favorite changes only update project metadata.

## Automatic model organization

Models gain labels and smart collections on import, after training and during
label refresh. Existing models are updated offline on first launch. In
**Models**, choose a collection dimension and click a collection to filter;
search and other model filters combine with that selection.

Architecture, type and source come from recorded model metadata. Style uses
explicit recognized publisher tags or custom labels: Photography, Anime,
Illustration, 3D and Pixel art. A model can belong to more than one style. No
recognized style means **Unclassified**; filenames are not used to guess visual
style. This is metadata-based organization, not visual inspection or an
AI-generated judgment of model quality. Hover a collection to see its reason.

The label button on each model edits custom labels and collections. These
survive automatic refreshes. Collection membership is a catalogue view; model
weights are never moved, renamed or copied. Removing a custom label can change
style membership. Grouping preferences selected by a workflow persist for those
models until changed again.

## Storage and portability

- Definitions: `data/automations/workflows/<id>.json`, indexed in SQLite.
- Library workflow runs: `data/automations/runs/<run-id>/workflow.json` and
  `run.json`.
- Generation workflow runs: `<project>/automations/<run-id>/workflow.json` and
  `run.json`.
- Generated images: `<project>/outputs/`, with the same provenance in PNG and
  JSON metadata.
- Export downloads the current definition as JSON. Import creates a new saved
  workflow. Definitions contain local project/model IDs, so choose installed
  resources after importing into another workspace.

Workflows execute validated node types. Agent nodes may call their explicitly
allowed tools; workspace nodes may run Python/Node scripts inside prepared
containers. Imported packages can include readable scripts, but importing does
not execute or enable them. The local API uses the same
Origin/Host/client-header boundary as the rest of Servus. A separate workflow
queue coordinates compute, provider, container and agent work; downloads remain
separate. Cancelling or restarting does not roll back completed changes. Run
history can resume eligible failed/stopped runs from completed-node checkpoints;
it refuses unknown external outcomes and unsafe partial-agent replay. An
unfinished node may repeat work, so this is not an exactly-once guarantee. Runs
never silently restart. Organization preserves existing labels and collections;
generation creates new outputs.

## Beta scope

Manual triggers only: no schedules, folder watchers, webhooks or training nodes.
Custom code uses the bounded workspace node, never host shell commands. Version
1 graphs have one starting point; version 2 supports multiple sources. Both
reject cycles and allow up to 20 steps and 40 arrows. There are up to 20 prompts
and 40 generated images per run. Generation/save branches must use the same
project. A model has at most 24 custom labels and 24 custom collections. Empty
filters can match zero models; review the preview counts. Completed-node
checkpoints support limited manual recovery, not rollback.

The editor uses MIT-licensed React Flow. All workflow execution and organization
code is included in Servus's MIT-licensed source. Saving is local. Running a
workflow may use a configured API provider or permitted web/MCP tools; their
configured data-sharing rules apply.

## Assistant building blocks

With Chat's **Assistant** switch on, the model can discover and use the same
automation services as the editor. The new read-only `automation_blocks` tool
lists supported blocks, input/output types, requirements and example recipes.
Passing `kind`, such as `text` or `agent`, returns that block's exact current
configuration schema. These schemas come from the executor, so the assistant
does not need to guess settings or unsupported nodes.

The normal sequence is
`automation_blocks → discover installed resources → save_workflow → preview_workflow → run_workflow → get_job`.
Creating a workflow does not run it unless execution was requested.
`list_workflows` lets the assistant find and reuse a saved workflow. Incoming
MCP uses the same tool catalogue; agent access still needs explicit grants.

| Example request                                                          | Connected blocks                                                     | Setup                                                 |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------- | ----------------------------------------------------- |
| “Turn these notes into Markdown and save them in a dedicated project.”   | Prompt list → Prompt template → Write with a model → Save text       | A supported local model or configured provider        |
| “Organize my image models without moving their files.”                   | Model library → Auto-label → Group models                            | Installed image models/LoRAs                          |
| “Research this topic and save a brief with source links.”                | Prompt list → Run an agent → Save text                               | An enabled agent with permitted web search/read tools |
| “Improve these image prompts, generate them, then favorite the results.” | Prompt list → Write with a model → Generate images → Favorite images | Compatible text and image models                      |

New workflows default to a dedicated environment: their own project binding and
private code workspace. `workflow_environment` reports its actual capabilities;
`open_workflow_workspace` binds an authorized chat to it. Docker/Podman is
needed only for container code. Container execution is CPU-only, with no network
or host mounts. App web/download tools are separate capabilities, not container
internet access.

For sharing, use the package export/import flow, which carries graph
definitions, readable assets and dependency references. Models are
resolved/downloaded during explicit preparation; weights and credentials are not
embedded. Plain graph JSON is also supported, but local resource IDs may need
rebinding. See [providers and workspaces](providers-workspaces.md).

## Next integration improvements

These are proposals, not implemented capabilities:

1. **Reusable workflows as tools:** give a saved workflow a typed input/output
   contract and a version, so an agent can call it with new inputs without
   rewriting the graph. Also make it usable as a node in another workflow.
2. **Triggers:** schedules, watched folders and webhooks with visible run
   history, deduplication and clear retry policies.
3. **Connectors and outputs:** OAuth email connectors and a desktop widget host.
   “Read my email and update a widget” still needs these adapters; a generic
   agent node alone cannot supply them. GPU video pipelines need their own
   supported runtime too.
4. **Chat result cards:** show the running step, cancellation and direct
   project/result links beside the assistant's answer, then offer “Save as
   reusable workflow.”

Deterministic blocks should do predictable file/model operations; agent blocks
should handle interpretation and tool choice. This keeps permissions,
performance and failure recovery easier to understand.

## Text workflows and editor controls (0.11.0)

- **Prompt template:** replaces the literal `{input}` placeholder for every
  incoming text. Other braces stay literal. Each rendered input is limited to
  8,000 characters.
- **Write with a model:** select an installed text model, instructions,
  temperature, reply limit and context window. Each prompt is isolated: no
  previous chat, shared conversation, assistant tools, skills or external MCP
  calls. The existing isolated model worker performs inference.
- **Save text to project:** choose a project and a filename prefix. The files
  are plain Markdown, numbered per step, under
  `<project>/automations/<run>/text/<step>/`. Text steps also keep their own
  replies/provenance immediately, even if a later step fails. Run history shows
  each text and supports downloading it.

Start with **Write and save** or **Improve image prompts**, alongside the
original organization and image-batch templates. Text output can feed another
template/text step or image generation. A run allows up to 40 model replies and
80 explicit text exports; all generation/save steps use one project. A text-only
workflow without a save step keeps results in the application's automation-run
folder. Cancelled runs retain completed replies; partially streamed replies are
not recorded as completed output.

**Arrange workflow** lays out columns in dependency order. **Fit workflow to
screen** restores the full graph view. **Focus** expands the editor; **Exit
focus** restores the page. A step picker opens settings without having to target
a small canvas node. Resizing fits the graph to its container; on narrow screens
the inspector moves below it. Local drafts and JSON export keep the full
settings.
