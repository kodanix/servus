# Pictures and projects

[All guides](README.md) · [Home](../README.md)

Open **Create** and press **Pictures** to describe a picture and make it. The
first time, Servus offers a picture model that suits your computer. Press the
star on a picture to keep it with your favorites.

Your projects are listed below the tiles. A project keeps pictures, files and
settings for one topic together. **…** on a project renames it, puts it away or
deletes it. **…** next to **Your projects** shows the ones you put away.

## Start with a template

Choose **New project**, pick a template, give it a name, and create it. **More
options** contains an optional project brief and the destination folder.
Templates organize the first workspace; any project can also use Images, a code
Workspace, or an Automation.

| Template       | First view                    | Prepared folders                        |
| -------------- | ----------------------------- | --------------------------------------- |
| Text to image  | Image studio                  | `outputs/`                              |
| Speech to text | Audio setup and project files | `inputs/audio/`, `outputs/transcripts/` |
| Text to speech | Audio setup and project files | `inputs/scripts/`, `outputs/audio/`     |
| Custom         | Project overview              | `inputs/`, `outputs/`                   |

**Audio templates prepare folders, not a working speech engine.** Servus does
not yet have built-in transcription or speech generation. The picker and
overview disclose this. A manual container workspace needs Docker/Podman, a
compatible model, dependencies and a script; exploring the model database does
not install an audio runner. Its files and exports use the existing workspace
controls and must be deliberately connected to your input and output folders.

The overview shows next steps, copyable folder paths, the editable brief,
downloaded project files, and links to the existing tools. **Explore models**
opens the database with the relevant task selected. Projects have template
labels and an **All templates** filter. Models remain in the shared library.
Choosing a template does not download models, create containers, enable
assistant permissions or run any task.

Template choice and brief are saved in the catalogue and portable
`project.json`. Existing projects without template metadata continue to open in
the image studio. Archive/restore retains both fields and all project files.
Template identity records the starting layout; additional tools remain available
without changing it.

The template catalogue is exposed through `GET /api/projects/templates`.
`POST /api/projects` and the assistant/MCP `create_project` tool accept
`template_id` (`text-to-image`, `speech-to-text`, `text-to-speech`, or `custom`)
and an optional `brief`. The HTTP project update accepts `brief` as well. The
default remains `text-to-image` for existing callers.

## Archive and restore

Archiving hides the project from the active list and keeps its folder intact.
Servus finishes saving the latest generation draft first. Images, favorites,
prompt and negative prompt, model and LoRA selections, LoRA strength, seed,
shape, quality and image count are retained. Dataset files, captions, training
configurations/results and automation run snapshots remain in the project
folder.

Choose **Archived → Restore & open** to return directly to the studio with the
saved generation settings. You can also choose **Restore project** in the
archived project's settings to return it to the active list. Training run
settings remain available through Train history. Changing or removing a model
outside the project can still make an old model selection unavailable.

## Delete permanently

Choose **Project settings → Delete project**. The confirmation shows the exact
folder, recorded image/dataset/run counts and any registered models that must be
preserved. Type the project's current name exactly, then choose **Delete
permanently**. **Keep project** cancels without deleting anything. This works
for active and archived projects.

Deletion removes the complete project folder, including manually added files,
outputs, metadata, drafts, dataset copies, training runs/checkpoints and
automation run snapshots. The corresponding project, output, dataset, training,
automation-run and job catalogue entries are removed too. This is not an archive
or a Recycle Bin operation and cannot be restored in Servus.

The shared model library is kept. Any registered image model, LoRA or text model
whose files/configuration are inside the project is copied into
`data/models/preserved-…/` or `data/text-models/preserved-…/` first, and its
library ID and metadata are retained with the new path. Model copies must
succeed before any project file is removed. Unregistered training checkpoints
are project files and are deleted with their run; completed registered LoRAs are
preserved as models.

Other projects, chat conversations, source images imported from outside the
project and shared automation definitions are kept. A shared workflow that
refers to a deleted project needs a new project selection before it can run.

Deletion waits until all queued/running work has finished or been stopped, since
a local import may be reading project files. It verifies the registered project
folder and `project.json` identity, refuses protected/overlapping folders and
does not follow junctions or symbolic links. If locked files prevent complete
deletion, Servus keeps the project catalogue/ownership marker for a retry and
reports the partial failure; files already removed cannot be recovered.
Preserved model copies remain safe.
