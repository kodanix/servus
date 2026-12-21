# Contributing

[Home](README.md) · [Documentation](docs/README.md) ·
[Architecture](docs/architecture.md)

Use Python 3.12 (newer versions are not supported yet because some
dependencies have no builds for them) and Node.js 22 or newer.
[uv](https://docs.astral.sh/uv/) installs the right Python for you.

**Linux**

```sh
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -e ".[inference,dev]"
.venv/bin/python -m pytest
.venv/bin/ruff check src tests
(cd frontend && npm ci && npm run build)
```

**Windows (PowerShell)**

```powershell
uv venv --python 3.12 .venv
uv pip install --python .venv/Scripts/python.exe -e ".[inference,dev]"
.venv/Scripts/python.exe -m pytest
.venv/Scripts/ruff check src tests
cd frontend; npm ci; npm run build
```

Servus targets Windows and Linux only; please do not add macOS-specific code or
build targets.

New here? Issues labelled **good first issue** are a friendly place to start, and
improvements to wording, translations and guides are just as welcome as code.
Servus is meant for people who are not technical, so prefer plain words in the
interface: say "chat engine" rather than "llama.cpp runtime", and keep advanced
options out of the everyday screens.

Keep HTTP routes thin; put filesystem, model and inference behavior in the
corresponding service. Add meaningful regression checks for persistence,
imports, cancellation and compatibility changes. Validate UI changes at desktop
and narrow widths. Do not commit model weights, prompts, output images, tokens,
logs, virtual environments, or the local database. Do not add telemetry or
hosted inference dependencies.

## Architecture and checks

Read [Architecture](docs/architecture.md) before introducing a new module.
Backend behavior belongs to `src/servus/modules/<feature>/`; frontend screens
and controllers belong to `frontend/src/features/<feature>/`. Shared UI and
transport helpers live under `frontend/src/shared/`. Keep dependency wiring in
the application shell and Python composition root.

Run the complete local check sequence on Windows with:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/check.ps1
```

On Linux, run the same checks one by one:

```sh
.venv/bin/python scripts/check-architecture.py
.venv/bin/python scripts/release-source.py
.venv/bin/python scripts/generate-api-types.py --check
.venv/bin/python -m pytest
.venv/bin/ruff check src tests scripts
node scripts/localize-ui.cjs --check
(cd frontend && npm run format:check && npx tsc -b --noEmit && npm run test:unit)
(cd desktop && npm ci && npm test)
```

The browser suite uses a disposable workspace on port 7866. The script never
publishes or commits. Use `-SkipBrowser` for a shorter iteration. When HTTP
response schemas change, run
`.venv/Scripts/python.exe scripts/generate-api-types.py`; do not hand-edit the
generated TypeScript file. Architecture and contract checks also run
independently:

```powershell
.venv/Scripts/python.exe scripts/check-architecture.py
.venv/Scripts/python.exe scripts/generate-api-types.py --check
```

Tests should assert user-visible behavior, data integrity and explicit
boundaries. Preserve recovery, cancellation, model-file ownership and human-only
deletion approval during refactors. Keep pure policies independent of HTTP and
persistence libraries.

Contributions are distributed under the project MIT license. Preserve dependency
license notices and identify model licenses separately.

## Documentation and screenshots

Guides live in `docs/` as plain Markdown, so they read well on GitHub. The same
files are built into a searchable website with
[MkDocs](https://www.mkdocs.org/); `mkdocs.yml` holds the menu and
`docs-site/hooks.py` adapts GitHub-only syntax at build time. Preview it with:

```bash
pip install -r docs-site/requirements.txt
mkdocs serve
```

`mkdocs build --strict` runs for every pull request that touches the guides and
fails on broken links. When you add a guide, add it to `nav` in `mkdocs.yml` and
to `docs/README.md`. Write for someone who has never used AI software: short
sentences, plain words, one step per line.

Take screenshots from a fresh, disposable workspace (set `SERVUS_DATA_DIR` and
`SERVUS_PROJECTS_DIR` to empty folders) so they contain nothing personal. Fill
it with a few made-up chats, projects, documents and tasks first, so pictures
show the app doing real work instead of empty lists. Use a 1280 × 900 window at
2× scale, save PNGs in `docs/assets/` and describe each image in its alt text.

## Prepare public source

Run `python scripts/release-source.py` to check the Git-visible source boundary,
including unstaged new files. The check rejects private/generated paths even
when tracked, model weights, recognizable credentials, private keys and
build-user home paths. It supplements review; it is not a guarantee that every
possible secret format can be detected.

Create a source archive with
`python scripts/release-source.py --output dist/Servus-source.zip`. The output
must be new and inside the ignored `dist/` folder. It contains only validated
source files, with deterministic archive metadata. Do not publish a ZIP of the
working directory.

Before publication, complete the [release checks](docs/validation.md), inspect
the exact staged files, and retain the update-signing private key in secure
local storage. Keep unit, integration, browser and desktop checks that protect
user behavior, privacy, migrations, packaging and recovery. Opt-in native checks
belong in `scripts/`; they must use disposable state and explicit model inputs
rather than a developer's live workspace.

## Clean a local checkout on Windows

Close Servus and development servers, then preview known build outputs, caches,
old installers and local development artifacts from the repository root:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/clean-workspace.ps1
```

Add `-IncludePersonalData` to also select local chats, projects, settings,
credentials, backups and model registrations. Shared model files, signing keys,
source, useful documentation, tests, dependencies and current installers are
kept. The reset covers this checkout only; installed-app data elsewhere is not
touched. Re-import retained models after a reset to restore their registrations.

After reviewing the preview, run the same command with `-Apply`. The script
requires typing `DELETE GENERATED FILES`, or `DELETE MY SERVUS DATA` when
including personal data. Deletion is permanent and does not use the Recycle Bin.
It refuses linked paths or a running Servus process and creates no cleanup
reports. Desktop build resources must be recreated before the next desktop
build; the existing browser interface is kept. The execution-policy option
applies only to this PowerShell process.
