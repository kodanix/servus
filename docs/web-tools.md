# Web, downloads and screenshot text

[All guides](README.md) · [Home](../README.md)

Version 0.16 uses DDGS automatic selection across its installed search
providers, with an independent Bing RSS fallback and a disclosed shorter-keyword
fallback. Relevance filtering applies to each result. If providers are blocked
or no relevant results exist, search returns `status: unavailable`, an empty
sources list and an explanation. The assistant caches identical searches within
the turn and ends a repeated unavailable search with a useful limitation message
instead of a generic two-action failure. Public search still depends on external
provider availability.

Servus 0.15 adds public web tools to Chat and saved automation agents. The
source, browser driver and OCR libraries are open source. No search API key or
new language/vision model is required. Internet search uses external public
search services; it is not a locally indexed search engine.

## Use it

1. Open **Chat**, choose an installed model or a tool-capable API connection,
   and switch **Assistant** on. New chats still start with Assistant off.
2. Ask naturally: “Search the web for Python's official documentation and
   summarize the installation instructions with links.” Search results include
   source links; `web_read` retrieves the actual page text.
3. For downloads, open **Chat settings → Tools & workspace → Save downloads
   to**, then choose a project. Alternatively name the project in your request.
   Ask: “Download this URL into my project as reference.txt.”
4. Ask to open a website, follow a link, click a button, fill an input or select
   an option. Servus uses a separate private Chromium session for that chat.
   **Close browser** in Chat settings discards the session and cookies.
5. Use the paperclip or paste an image into the composer. PNG, JPEG and WebP
   screenshots are read locally using OCR. You can send up to four images per
   message, 10 MB and 24 megapixels each. Click a sent thumbnail to inspect the
   extracted text or open the original normalized image.

**Screenshot support means text extraction.** It does not give a text-only model
visual understanding of diagrams, photos, faces, colors or layout. Browser
screenshots have the same limitation. No readable text produces an explicit
empty-text result, not an invented image description. OCR is imperfect,
particularly for small text, unusual fonts and unsupported writing systems.
Extracted text is also provided in later turns and explicitly shared chat
context. Image pixels stay local; with an API model, extracted text is included
in the messages sent to that provider.

The browser currently controls one top-level page per conversation/run. Login
walls, CAPTCHAs, unsupported frames, popup-based applications and anti-bot
systems can block it. It cannot use your personal browser login or promise
access to every website. Downloading a file does not install or execute it.
Model imports still use the existing validated model import tools; code runs
require a separately granted container workspace.

## Results and storage

- Expand an assistant action for source links, screenshot text, downloaded
  files, arguments and detailed results.
- Files are stored in `<project>/downloads/<unique-id>-<name>`. The original
  URL, final URL, byte count and SHA-256 are saved in the catalogue and a
  `.servus.json` sidecar. Existing files are never overwritten.
- **Chat settings → Tools & workspace** and **Project settings → Project
  downloads** show progress, cancellation, failed-job retry, saved file links
  and copyable paths. Default file limit: 512 MiB; an explicit tool argument can
  allow up to 4 GiB. Downloads stop after 30 minutes and preserve a 128 MiB disk
  reserve.
- Downloads use the separate download queue. Saved job inputs support retry. A
  `.part` file is flushed before the final atomic move; startup recovers
  completed commits and removes interrupted partials. Interrupted jobs are
  marked failed and can be retried, not silently restarted.
- Attachments live in `<data>/chats/<chat-id>/attachments` (the chat record is
  authoritative for its folder). Chat branches and duplicates copy their image
  assets. Chat archives retain them. Workspace backups include attachment and
  project download files without requiring model weights.
- Permanent project deletion includes its downloads and sidecars, keeps the
  shared model library, and clears chats' selected download-project reference.

## Tool interface

All tools use the shared application adapter and audit history. `request_id`
supports durable idempotency for downloads and browser actions. Chat uses its
own session; saved agents get a session per run and can only download into the
run's project. Grant the tools explicitly in **Automations → Agents**. Imported
agent definitions remain disabled until reviewed and enabled.

| Tool                 | Arguments                                                                                                        | Result                                                           |
| -------------------- | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `web_search`         | `query`, optional `limit` (1–8)                                                                                  | Titles, snippets, source URLs                                    |
| `web_read`           | `url`                                                                                                            | Title, bounded page text and source URL                          |
| `download_file`      | `url`, optional selected `project_id`, `filename`, `max_bytes`                                                   | Download job; await completion before claiming success           |
| `browser_open`       | `url`                                                                                                            | Page text, `snapshot_id`, visible element IDs                    |
| `browser_read`       | none                                                                                                             | Fresh observation and element IDs                                |
| `browser_action`     | current `snapshot_id`, `action`; `element_id` for click/type/select/press; `text`, `key` or `pixels` as relevant | Updated observation                                              |
| `browser_screenshot` | none                                                                                                             | Local screenshot and OCR text (agents retain OCR in run history) |
| `browser_close`      | none                                                                                                             | Session closed, cookies discarded                                |
| `read_screenshot`    | `attachment_id` from this chat                                                                                   | Saved screenshot metadata and OCR text                           |

Browser actions are `click`, `type` (replace an input), `select` (option value),
`press` (limited keys), `scroll` and `back`. IDs come from observed visible
controls. Each action changes the snapshot ID; stale snapshots or element IDs
are rejected. Models cannot supply JavaScript or arbitrary selectors. Sessions
expire after 15 minutes of inactivity on the next browser-session request, with
at most four open sessions. Close a browser explicitly when finished.

Incoming authenticated MCP exposes search, page reads and project downloads.
Browser/screenshot tools require a bound in-app chat or saved agent, so they are
absent from incoming MCP discovery. The incoming MCP reference is
[mcp-tools.json](mcp-tools.json); `GET /api/assistant/tools` includes the in-app
browser and screenshot schemas too.

## HTTP endpoints

The existing local-origin and `X-Servus-Client: 1` write boundary applies. These
are single-user local APIs, not public authenticated endpoints.

| Method / path                            | Purpose                                                                            |
| ---------------------------------------- | ---------------------------------------------------------------------------------- |
| `GET /api/web/chats/{id}`                | Private browser status and selected project downloads                              |
| `POST /api/web/chats/{id}/close`         | User closes that browser, including when Assistant is off                          |
| `GET /api/web/projects/{id}/files`       | Latest 200 project file records                                                    |
| `POST /api/web/downloads`                | Queue a user-requested download (`202`); explicit `project_id` required            |
| `GET /api/web/files/{id}/content`        | Saved bytes as an attachment, never served as executable HTML                      |
| `POST /api/text/chats/{id}/attachments`  | Raw image body; URL-encoded `X-File-Name`; normalized image and OCR record (`201`) |
| `GET /api/text/attachments/{id}/content` | Normalized PNG                                                                     |

`POST /api/text/chats/{id}/messages` accepts optional `attachment_ids`.
Ownership is checked; a model cannot read arbitrary files or another chat's
attachments. `web_project_id` is a nullable Chat create/update setting.

## Implementation boundaries

`modules/web_access` owns downloads, persistence and actor/session permissions.
`infrastructure/web` owns search/HTTP transport, the Chromium adapter and OCR.
`modules/chat/attachments.py` owns attachment storage and prompt context;
`modules/assistant/web_tools.py` provides shared tool adapters. UI components
live in `features/web` and Chat's component folder.

Every web connection, including browser subrequests and redirects, goes through
an authenticated loopback proxy. The proxy validates all resolved addresses,
rejects local/private/link-local destinations, and connects to the validated
numeric address. This checks DNS again at the connection boundary rather than
trusting a previous URL lookup. Only public HTTP(S) is allowed; embedded
credentials and unsupported protocols are rejected. Chromium uses an isolated
context, blocks service workers and WebSockets, disables automatic downloads and
closes popups. It runs with Chromium's normal sandbox, not `--no-sandbox`. Never
expose this proxy or the app to the LAN.

Page text, search snippets and image text are untrusted data in the model
instructions. They cannot grant application permissions. Assistant-off and
agent-grant checks apply before dispatch and again after queued browser work.
Browser actions can change external sites: the model is instructed to stay
within the user's explicit task and to avoid purchases, messages, account
changes or permanent deletion without the required user authorization. These
instructions are not a formal guarantee against prompt injection; use trusted
sites and inspect action history. There is no general host-shell tool.

## Setup and validation

`Setup-Servus.cmd` installs pinned dependencies and Playwright Chromium. For an
existing environment:
`uv pip install --python .venv/Scripts/python.exe -r requirements.lock`, then
`.venv/Scripts/python.exe -m playwright install chromium`. OCR uses packaged
ONNX weights on the CPU, not the GPU.

`tests/integration/test_web_access.py` covers the network boundary, real browser
controls, isolation, downloads, recovery, OCR and attachment branches. Chat
browser tests cover the new controls, source/file cards and 320-pixel layout.
`scripts/smoke-web.py --model-id <installed-id>` runs opt-in real local-model
search/read/download/browser checks in an isolated catalogue under `artifacts`;
it reads model metadata from the running app and never changes its chats. Unload
the live model before this test. Results and test downloads remain in that
isolated artifact folder.
