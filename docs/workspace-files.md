# Workspace files

[All guides](README.md) · [Home](../README.md)

Servus keeps personal files separate from the installed app. Models are shared
across projects; deleting an ordinary project does not delete the shared model
library. Normal app uninstall preserves personal data.

## Where files live

| Installation    | Personal root                                             |
| --------------- | --------------------------------------------------------- |
| Windows desktop | `%LOCALAPPDATA%\Servus`                                   |
| Linux desktop   | `$XDG_DATA_HOME/servus`, normally `~/.local/share/servus` |
| Source checkout | The checkout folder, unless overridden                    |

Use **About Servus → Open data folder** in the desktop app to reveal the actual
personal root. **More → Performance → Storage** shows item paths and storage sizes. Default project and
data folders beneath the root look like this:

```text
Projects/Your project-xxxxxx/
  project.json
  outputs/
    timestamp-id.png
    timestamp-id.json
  automations/<run-id>/
    workflow.json
    run.json
data/
  library.sqlite3
  models/
  text-models/
  chats/<chat-id>/
    chat.json
    <message-id>.request.json
  automations/
    workflows/<workflow-id>.json
    runs/<library-run-id>/
  servus.log
```

Projects and the model library can also use other locations. Choose a parent
folder when creating a project, or use the checked model-library move workflow
under **Settings → Storage**. Use backup/restore to transfer a workspace
between a source checkout and the installed desktop app. See
[backup and storage tools](operations.md) and [project deletion](projects.md).

Source launch defaults can be changed with `SERVUS_DATA_DIR` and
`SERVUS_PROJECTS_DIR`. Desktop launches choose their own managed roots. Existing
`SIMPLER_DATA_DIR` / `SIMPLER_PROJECTS_DIR` settings remain compatible in source
launches. Renaming the application does not rewrite old images; new images
include both `servus` and legacy `simpler` PNG metadata keys.

## Model labels and collections

Labels come from bounded safetensors headers, model configuration and model-card
tags; they do not inspect generated content. Orange labels describe detected
properties, dashed labels indicate a family selected on import, and blue labels
are publisher claims. Unknown properties remain unknown. A model's refresh
action re-reads local metadata without downloading its weights.

Smart collections update when models are imported, trained, relabeled or
organized. Styles use explicit publisher or custom tags; a filename alone never
assigns a style. Models without a recognized style tag appear in
**Unclassified**. Edit labels to add your own tags and collections. Organization
never moves model weight files.

Public ungated Hugging Face models need no account. Tokens supplied for an
import stay in memory for that import; an existing Hub login or `HF_TOKEN` can
also be used. Local downloaded models run without an external inference service.
Optional API providers use their separately configured credentials and send
selected context to that provider.
