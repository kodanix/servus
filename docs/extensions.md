# Skills, Chat Tools and MCP connections

[All guides](README.md) · [Home](../README.md)

> [!TIP]
> Extensions is an advanced feature. If it is not in the sidebar, turn on
> **Settings → Show advanced features**.

Open **Extensions** in the sidebar, or **Model skills & tools** from Chat.
Skills, MCP connections, Chat Tools and activity have separate tabs. Skills and
connections support search/model filtering. All custom extension code and the
bundled guide are MIT licensed. Third-party files and servers keep their own
licenses.

<details>
<summary>On this page</summary>

- [Chat Tools](#chat-tools)
- [Organize, inspect and switch on/off](#organize-inspect-and-switch-onoff)
- [Permanent deletion](#permanent-deletion)
- [Writing a skill](#writing-a-skill)
- [Importing from GitHub](#importing-from-github)
- [MCP connections used by models](#mcp-connections-used-by-models)
- [Permissions, confirmation and activity](#permissions-confirmation-and-activity)
- [Local management API](#local-management-api)

</details>

## Chat Tools

**Extensions → Chat Tools**, next to MCP connections, lists the built-in
assistant capabilities returned by the running app. The current catalogue has 61
tools, grouped into web/browsing, models, projects/images, automation, code
workspaces, tasks/documents, training, app/chat and MCP access. Counts come from
the server; newly introduced tools remain visible under Other tools until they
receive a category.

Search by a readable tool name, category, description or exact identifier, or
select a category. Each group explains its purpose. Each tool shows whether its
registered contract can make changes and whether it declares network access.
Expand a row to inspect the original tool definition, including its description
and input schema. Technical identifiers and JSON remain unchanged; directory
labels and explanatory copy support all eleven interface languages.

This is a capability directory, not an access toggle or a guarantee that every
tool is ready for every chat. Turn on **Assistant** in the intended chat; model
support, selected project/workspace, installed dependencies and existing
permissions still apply. External MCP tool grants remain in **MCP connections**.
Browsing the directory makes only read requests and does not execute tools,
install dependencies or grant permissions.

The directory uses `GET /api/assistant/tools`, the existing shared resource
cache and shared tool labels. Client-side categories are presentation metadata;
authorization and schemas remain owned by the backend. Keyboard arrows/Home/End
navigate the Extensions tabs, and narrow screens show them in two rows.

## Organize, inspect and switch on/off

Both skills and MCP connections have a **Collection** and up to twelve **Tags**.
Edit these under **Read & configure**. Collections appear as named sections;
items without one appear under Ungrouped. Search includes names, descriptions,
collections and tags. Model filtering is always visible; **Filters** opens
collection, Enabled/Disabled and sorting controls. The count shows how many
items match.

Each card has a direct **on/off switch**. Turning it off preserves instructions,
model assignments, endpoint/command, permissions and organization. An enabled
item with no assigned models or allowed tools explains why it is not usable yet.
Pending external-tool approvals are revoked when a connection is switched off;
switching it back on does not revive old approvals. Changes affect future
requests; an already submitted reply or external operation may finish.

**Details** is a reading view: formatted Markdown for a skill; plain-language
connection, authentication, tool descriptions and permissions for a server. It
also shows model assignments, source/revision, the local file path and export
controls. Markdown HTML is not executed and remote images are not loaded
automatically. **Configure** opens the editor. Skill exports are SKILL.md;
server exports are mcp.json with enablement and model/tool permissions cleared
for portability.

## Permanent deletion

Use the trash icon on a card or **Delete** in Details. Review the exact managed
paths and type the item's full name before **Delete permanently**. **Keep
extension** cancels.

- A skill deletion removes its catalogue entry, model assignments and
  Servus-owned SKILL.md/binding.json. An empty managed folder is removed;
  additional files placed there by the user are preserved.
- A connection deletion removes its catalogue entry and managed mcp-ID.json, and
  revokes pending approvals. It does not uninstall server software or delete the
  source configuration that was imported.
- Original imports, models, chats and action history remain. Links/redirected
  paths and registered model files are not removed.
- A connection cannot be deleted or reconfigured during an active discovery/tool
  call. Its off switch remains available. This prevents a late server response
  from restoring deleted or disabled configuration.

Deleting the bundled Servus guide persists across restarts. To restore it
deliberately, use the recommended starter setup/guide button in Chat. That
re-creates the guide and assigns it to the recommended model.

These are permanent removals, not archives. No deletion tool is exposed to the
local model; the confirmation occurs in the human UI.

## Writing a skill

A skill is human-readable Markdown instruction text. It changes the guidance
supplied to a model; it does not fine-tune weights or execute a script.

1. Choose **New skill**, or **Import from file / GitHub**.
2. Read/edit its name, description and instructions.
3. Assign the models that should use it and enable it.
4. Choose **Try in Chat**, select an assigned chat model, then **Open chat**.
   Send your own message to try the instructions.

Imported skills start disabled and unassigned. An enabled skill assigned to a
text model is added to that model's system instructions for new replies in
ordinary chat and assistant mode. Each reply records the applied skill
names/IDs/hashes in its request snapshot. Existing replies do not change.
Instructions are bounded to 24,000 characters in total per reply. Other models
do not inherit the skill.

The card explains its current state: **Switched off**, **Needs a model**,
**Planning guidance** (image models only), or **Ready for Chat**. Clicking a
skill's title opens its readable details. The editor places instructions beside
model assignments and an activation summary. The bundled **Getting started**
collection follows the same rules: enabling its guide does not assign it to
every model.

The bundled **Servus guide** covers model choice/import checks, automatic
context and memory tradeoffs, project templates, skills versus tools, isolated
chat context, and truthful job/result reporting. Its readable source is
`src/servus/modules/extensions/guide.py`. On startup, an unchanged original
bundled guide upgrades to the new instructions; custom text, external imports,
enablement, model assignments, collection and tags are preserved. A deliberately
deleted guide stays deleted. This supplies better guidance, not new tools or a
guarantee that every model follows it.

**Try in Chat** creates an isolated conversation explicitly selecting that one
skill. It does not send a message or enable Assistant tools; opening the chat
can prepare its local model according to the normal keep-loaded behavior.
Disabled, deleted or unassigned skills cannot be selected through this action.
Existing chats and profiles keep their selections; a profile that excludes a
skill will continue to exclude it.

Replies with recorded skills have a collapsed **N skills included** detail. This
confirms which instructions were supplied, not that the model followed every
instruction. Skills guide replies; tools and MCP connections provide executable
capabilities.

Skills assigned to image models are available to the assistant as planning
instructions through `list_models`. They do not automatically rewrite image
prompts or alter tensor inference. A text model is needed to interpret those
instructions.

Example `SKILL.md`:

```markdown
---
name: Patient tutor
description: Explain settings in simple steps
license: MIT
group: Writing
tags: [clear, explanations]
---

Use short paragraphs and concrete examples. Explain one parameter at a time. Use
measured workspace facts when tools are available.
```

Servus writes editable copies to `data/extensions/skills/<id>/SKILL.md` with a
`binding.json` sidecar. The app catalogue is authoritative while running; after
editing a file externally, import the edited file to apply it. Editing through
the UI updates both the copy and catalogue. The original source is preserved.
Disable a skill to stop using it.

## Importing from GitHub

Accepts a local UTF-8 `SKILL.md`/`mcp.json`, a folder containing that file, a
public `https://github.com/owner/repo` root, or a GitHub `/blob/ref/path` link.
Repository roots use `SKILL.md` or `mcp.json` at the root. For branch names
containing slashes, supply a commit hash.

Servus resolves the Git reference to an immutable commit and fetches only the
selected file (at most 64 KiB). Source, revision and content hash are recorded.
It does not need Git installed, clone a repository, run installation hooks or
execute downloaded code. There is no automatic background update. Multi-file
skill packages, private repositories, other Git hosts and automatic
server-package installation are outside this release.

The editor uses the imported instructions/configuration fields; extra scripts or
relative references are not fetched. Review third-party instructions before
assigning them.

## MCP connections used by models

These are **outgoing** connections to external tools. Servus's separate
**incoming** MCP server lets another client operate Servus and remains under
**Text → MCP & tools**; see [the server reference](mcp.md).

1. Add a server manually or import its `mcp.json`.
2. Configure a Streamable HTTP URL, or an installed local executable and its
   arguments.
3. Save, then **Discover tools**. Discovery contacts the endpoint or launches
   the configured local process.
4. Inspect tool descriptions and schemas. Allow the desired tools, assign text
   models and enable the connection.
5. Turn on Assistant mode in a chat using an assigned model. The assistant can
   list available external tools and call the allowed ones.

Import and Save do not execute a server. **Discover tools does execute a
configured local command.** Use installed, trusted server software. Commands are
passed as an executable and argument array without shell interpolation.
Package-manager commands can themselves install/run code; Servus does not
sandbox such commands. The SDK inherits its minimal default environment; custom
stdio environment mappings are not supported yet.

Example HTTP `mcp.json`:

```json
{
  "name": "My local tools",
  "description": "A locally installed MCP server",
  "transport": "http",
  "url": "http://127.0.0.1:9000/mcp/",
  "token_env": "MY_TOOLS_TOKEN"
}
```

Example local command:

```json
{
  "name": "My Python tools",
  "transport": "stdio",
  "command": "C:\\Tools\\server\\.venv\\Scripts\\python.exe",
  "args": ["C:\\Tools\\server\\main.py"],
  "cwd": "C:\\Tools\\server"
}
```

These are examples; the referenced server must exist. One file defines one
Servus connection, not a provider-specific `mcpServers` wrapper. Imported
enablement, model bindings and tool permissions are always cleared. The UI
exports a portable configuration and displays the saved path; the full local
record lives at `data/extensions/mcp-<id>.json`.

HTTP requires HTTPS except for loopback HTTP. Tokens are referenced by
environment-variable name, never saved as values in configuration; set the
variable in the process that starts Servus and restart. URLs cannot contain
credentials or query strings. Local HTTP/stdio have been integration-tested
using the pinned official Python MCP SDK 2.3.0.

## Permissions, confirmation and activity

Ordinary chat cannot call tools. An external tool needs an enabled connection,
assignment to the active text model and an explicit tool allowlist entry.
Arguments are validated against its discovered JSON schema, without external
schema downloads.

Requested allowed actions run automatically. Tools with deletion-like names
(including camelCase), an explicit destructive annotation, or a checked **Ask
before running** setting prepare an expiring request. **Activity → Pending
actions** shows the exact server, tool and arguments. Type the exact tool name
to approve, or reject. The model cannot approve. Requests expire after one hour
and changing the server/catalogue invalidates old approvals.

A tool's name/schema/annotations cannot prove its real side effects. Remote
operators and local executables remain a trust boundary; inspect allowed tools
and mark additional ones for confirmation as appropriate. Servus cannot
guarantee detection of deletion hidden inside a misleadingly named third-party
tool.

Calls have a 90-second overall deadline. Tool lists are limited to 100 entries,
schemas/catalogues and arguments are bounded, and displayed results are
truncated at 32,000 characters. Calls and approvals have local audit records. A
timed-out call may already have changed external state; inspect that server
before retrying. Stopping the assistant prevents subsequent decisions but cannot
undo an already transmitted external operation. A restart marks in-flight
records interrupted without replaying them.

Configuration permission changes are checked on subsequent calls. A connection's
discovered schema may change when you choose Discover tools; review it again.
The incoming Servus MCP endpoint does not delegate to outgoing connections
because it has no selected chat-model context.

Implementation: `src/servus/modules/extensions/`,
`frontend/src/features/extensions/`, shared assistant catalogue. SDK:
[official Python MCP client transports](https://github.com/modelcontextprotocol/python-sdk/blob/v2.3.0/docs/client/transports.md).

## Local management API

The existing local UI Host/Origin/client-header boundary applies. Replace
`{kind}` with `skills` or `connections` and use catalogue IDs.

| Endpoint                                    | Purpose                                                                              |
| ------------------------------------------- | ------------------------------------------------------------------------------------ |
| `PATCH /api/extensions/{kind}/{id}/enabled` | Set `{"enabled": true/false}` without replacing other settings.                      |
| `GET /api/extensions/{kind}/{id}/deletion`  | Preview the name, files, assignments and preservation scope.                         |
| `DELETE /api/extensions/{kind}/{id}`        | JSON body `{"confirmation": "Exact name"}`; revalidates paths and active operations. |
| `GET /api/extensions/{kind}/{id}/document`  | Portable readable export as JSON containing filename/content.                        |

The existing create/update/import routes accept `group` and `tags`. Collection
labels are at most 60 characters; tags are at most 40 characters each and
deduplicated without case sensitivity. No directories or model files are moved
by organization. Lifecycle/ownership guards are isolated in
`src/servus/modules/extensions/lifecycle.py`.
