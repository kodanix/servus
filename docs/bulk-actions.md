# Navigation and bulk actions

[All guides](README.md) · [Home](../README.md)

The menu has **Chat, Create, Files** and **Models**; **More** opens **Tasks,
Automations, Train, Add-ons** and **Performance**. What Servus did earlier, with
retry and result controls, is under **More → Performance → History**. Backups and
moving the model library are in **Settings → Storage**. Running work appears in
the small indicator beside the gear.

## Projects

Search by name and sort by newest, recently updated, name or image count. Choose
**Select projects**, click cards or checkboxes, and use **Select all shown** or
**Clear**. Shift-click selects a range; Esc leaves selection mode. Selection is
limited to 500 items per action. Search/view changes clear selection, and
background updates remove missing items from it.

- **Archive selected** keeps files, models and saved settings.
- **Restore selected** returns projects to the Active view with their saved
  settings; it does not unexpectedly open a different project.
- **Delete selected** first checks every selected folder, then shows names and
  paths. Type `DELETE N` for the displayed count to enable permanent deletion.
  The existing checked deletion service preserves registered models, including
  models imported inside a project folder. Unregistered files inside deleted
  project folders are removed along with everything else.

The current project's pending draft is flushed before its archive or deletion.
Batches report successful items and individual failures; failed projects remain
selected. Deletion checks current names and active jobs again at execution.
Confirmed file deletion cannot be undone.

## Generated images

Search prompts, model names and filenames. Sort by newest, oldest or largest
pixel dimensions. All images/Favorites filters combine with search. Sort
preferences are remembered in the browser.

**Select images** supports the same checkbox/card, range, select-shown and clear
interactions as projects. Actions:

- Favorite or unfavorite the selected images together.
- Download a ZIP containing each PNG, its JSON settings (prompt, model, seed,
  parameters, favorite state), and a selection manifest. One download supports
  up to 500 images / 512 MiB of image data; temporary server files close after
  streaming.
- Permanently delete selected PNGs and their JSON sidecars after typing the
  displayed `DELETE N` confirmation. The project count, cover, favorite IDs and
  automation/job image references update together. Remaining images and model
  files are preserved. Deletion waits for work using that project to finish.

Every request validates that all IDs belong to the selected project before
changes begin. File operations reject escaped/linked paths and registered model
assets. Missing files may be removed from the catalogue through deletion, but
prevent export with a useful error.

## Recovery and implementation

Catalogue migration v2 creates `file_deletes`, with an automatic pre-upgrade
SQLite backup. Image deletion commits record changes, project/history mirrors
and exact file cleanup intents in one transaction. Cleanup only unlinks checked
PNG/JSON files directly under `outputs`; it never recursively deletes a folder.
Interrupted cleanup resumes during startup. If a file is locked, the response
explains that it must be closed before restarting to finish cleanup.

Frontend selection and review primitives: `useSelection.ts`, `SelectionBar.tsx`,
`BulkDelete.tsx`. Project/image action hooks handle feedback and partial
results. Existing project endpoints are reused. New image endpoints are scoped
to `/api/projects/{project_id}/outputs`: `PUT /favorites`, `POST /export`, and
`POST /delete`. Requests use the existing local-origin/client-header
protections.

Backend tests cover cross-project requests, wrong confirmations, active work,
path/model protection, ZIP contents, cover/history maintenance, migration
backups and interrupted cleanup. Browser tests exercise the complete
selection/action flow using disposable workspaces, not user data.
