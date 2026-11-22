# Release validation

[All guides](README.md) · [Home](../README.md)

Servus keeps automated tests for behavior, data integrity, security boundaries,
migration/recovery, localization and desktop packaging. Test fixtures use
disposable data; native model checks are explicit opt-in operations. Historical
developer-machine transcripts and one-off reports are not release documentation.

## Checks

Run the complete Windows sequence with
`powershell -ExecutionPolicy Bypass -File scripts/check.ps1`. Individual
cross-platform checks are:

```sh
python -m ruff check src tests scripts
python scripts/check-architecture.py
python scripts/generate-api-types.py --check
python scripts/release-source.py
python -m pytest -q
npm --prefix frontend run format:check
npm --prefix frontend run test:unit
npm --prefix frontend run localization:check
npm --prefix frontend run build
npm --prefix desktop test
cd frontend
npx playwright test
```

Install dependencies first as described in [contributing](../CONTRIBUTING.md).
Browser tests start an isolated backend on port 7866. Reports and screenshots
are generated under the ignored `artifacts/` directory. The full check does not
publish or commit anything.

## Scope

- Backend tests cover persistence, models, downloads, projects, jobs, assistant
  actions, context budgets, extension permissions, provider reservations,
  controlled web access, sandbox boundaries, backup/restore and project-owned
  tasks/documents.
- Frontend unit tests cover shared resources, change subscriptions, data
  normalization, locale placeholders and dictation processing.
- Browser tests cover user workflows, chat scrolling/search, tool discovery,
  narrow/short layouts, both themes, keyboard access, RTL and supported
  translations.
- Desktop tests cover trusted IPC, startup, preferences, updates, microphone
  permissions and quick capture. Native installer checks require the built
  package; the browser suite is not an installer test.
- The release-source check enforces the publication boundary and can produce a
  clean archive. It is a local check, not an external security certification.

## Native checks

Retained `smoke-*.py` scripts use isolated catalogues for GGUF/Transformers
context, chat residency and web tools. Speech validators accept an explicit
synthetic audio file and model-data directory. They may need installed weights,
additional runtime dependencies and free hardware; do not run them against
private chats or accounts. Desktop smoke scripts accept disposable profiles and
explicit runtime/package paths.

Build installers on each target OS using
[desktop development](desktop.md#build-from-source). Test fresh installation,
first-run model setup, an actual reply, upgrade/downgrade protection and
uninstall with the exact release artifacts. Validate private runtime paths and
signature/hash checks. The local updater signing key must never enter an
archive.

## Release limitations

The source-publication check validates the selected source files. It does not
erase local personal data or certify an installer.

Before a desktop release, validate fresh installation, upgrade and uninstall on
each target OS with the exact packages being published. Publish signed update
manifests and verify an upgrade from an earlier installed version. Windows
builds currently have no Authenticode publisher signature; update signatures are
a separate mechanism. See the
[release procedure](desktop.md#maintainer-release-procedure).

Native microphones, GPU/model combinations and account integrations need their
own relevant checks. Translation coverage checks do not replace native-speaker
review. Record the actual validation scope and known limitations in each public
release's notes.

Test success does not establish image quality, model reasoning quality,
universal model compatibility, website availability, natural translation
quality, or microphone/GPU performance on other computers. The existing Vite
large-chunk advisory is a build-size warning, not a compilation failure.
