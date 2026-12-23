# Cloud AI and isolated workspaces

[All guides](README.md) · [Home](../README.md)

You can use models from OpenAI, Anthropic, Google, OpenRouter, Groq, Mistral,
DeepSeek and other services in the same chats. You need an account and an API key
from that service. Models on your own computer keep working without any account.

## Connect a service

1. Open **Models → Cloud AI** and press the service.
2. Press **Get a key**, create one in your account, and copy it.
3. Paste it and press **Connect**. Servus checks the key, reads which models you
   may use and picks good defaults.
4. Choose one of its models at the top of any chat.

![The Cloud AI page with the services you can connect.](assets/cloud-ai.png)

What you write in those chats is sent to that company, which may charge your
account. **Another service** connects any address that works like OpenAI's.
Programs on this computer such as Ollama or LM Studio need no key. **…** next to a
connected service changes the key, switches it off or disconnects it. Limits for
context, output, prices and a monthly budget are under the expert options.

OpenAI uses Responses with `store=false`; compatible endpoints use streaming
Chat Completions. Provider retention and billing follow the provider's terms.
Servus never silently switches a local conversation to an API model. No paid
request was used during implementation validation: protocol and browser tests
used a local fake provider.

Keys live in an allowlisted OS credential backend or process memory, outside
SQLite, browser storage, job inputs and backups. Replacing/forgetting a key is
separate from model configuration. Restored connections are disabled and need a
new key. Changing endpoint identity removes its credential binding. API error
messages and validation errors do not echo submitted keys.

Unknown prices/usage stay unknown. A money budget requires configured prices,
reserves before dispatch and retains uncertain reservations. It is a local
control rather than a guaranteed provider billing cap. Submitted requests are
not automatically retried; stopping local consumption does not prove the
provider stopped billing.

## Create an isolated workspace

1. Create or open a **Project**, then choose **Workspace**.
2. **New workspace** → Python or Node.js → **Create workspace**. An example file
   shows how to start.
3. **Prepare environment** resolves the template to an immutable image digest
   and downloads declared dependencies. An existing Docker or Podman
   installation must be running; Servus does not install or start it
   automatically.
4. Use **Files & run** to edit and run code. **Save & run** saves the current
   edit first. **Run history** shows output and exit status; **Export files**
   downloads an ordinary ZIP.
5. Enable **Allow the assistant to use this workspace**, then open **Chat >
   Chat settings → Tools & workspace → Container workspace** and select it with
   Assistant mode on. Both permissions start off.

The model can configure a supported recipe, prepare it, write/read files and run
commands. It cannot choose host mounts, access provider keys, install a host
runtime, change container security flags or enable its own permission. Access is
checked again at dispatch, including queued work.

Environment settings expose engine, template, CPU/RAM/scratch/time limits and
optional HTTPS dependencies pinned by SHA256. Python wheels and npm archives
install offline inside the restricted environment. Human-readable definitions
and run records stay in the project; the resolved image digest is visible under
Environment details.

### Isolation and persistence

- Initial execution is **CPU-only and offline**, with no host bind mounts,
  engine socket, GPU or credential environment.
- Each command uses capped tmpfs scratch, read-only root and
  process/CPU/RAM/time/output limits. A trusted container supervisor launches
  task code as UID/GID 1000 with no effective capabilities and no privilege
  escalation.
- Descendants are reaped before collection. Linked/special files, invalid paths,
  oversized output and bad hashes are rejected. Only validated snapshots become
  saved project files.
- Saved files survive stopping/restarting. Running scratch is temporary: a crash
  retains the previous saved snapshot, not unsaved work.
- Interrupted external work is reconciled without replay. Unavailable cleanup
  remains visibly uncertain and blocks unsafe reuse/deletion.
- Deletion requires the workspace/project name. Project deletion includes
  workspace snapshots and agent runs while preserving shared models. Backups
  require idle saved state and restore with fresh ownership and permissions off.

Docker was tested natively on this Windows machine, including Python/Node
isolation, timeouts, offline dependencies and isolated MCP. Podman has the same
adapter/profile checks but was not installed here and remains unverified on this
machine. Automatic runtime installation, arbitrary Dockerfile/Compose builds,
persistent network access, GPU containers and offline bundles containing weights
are outside this release.

## Saved agents and MCP

Open **Automations → Agents → New agent**. Choose a model, instructions, optional
workspace and explicit allowed actions. Advanced settings contain skills,
individual MCP grants and step/time limits. Save and enable it, then add an
**Agent** workflow step. Imported agents start off with tool grants cleared.

Chat and saved agents use one bounded tool loop. Workspace, project, model and
grants are checked at dispatch. Incoming MCP clients do not gain workspace
execution tools. Request identities are scoped to their conversation, agent run
or authenticated MCP token.

In **Add-ons → Connections**, choose **Isolated workspace · stdio** for a server
present in a prepared workspace. Select its executable/arguments, discover and
allow tools, then assign models and conversation/agent permissions. It runs
under the same offline limits. Existing configured host stdio/HTTP connections
remain separate choices. Imported MCP definitions cannot execute or enable
themselves.

## Developer map

| Responsibility                    | Source                                                            |
| --------------------------------- | ----------------------------------------------------------------- |
| Model references and routing      | `core/model_execution.py`, `runtime/model_router.py`              |
| Connections, reservations, usage  | `modules/providers/`                                              |
| HTTP/SSE and OS vault             | `infrastructure/providers/`, `infrastructure/secrets/`            |
| Workspace lifecycle and snapshots | `modules/sandboxes/`                                              |
| Engines and trusted supervisors   | `infrastructure/containers/`                                      |
| Shared tool loop and agents       | `modules/assistant/session.py`, `agents.py`, `workspace_tools.py` |
| Composition                       | `app/dependencies.py`, `app/feature_bindings.py`                  |
| Backup authority rules            | `modules/workspace/portability.py`                                |

API groups: `/api/providers`, `/api/sandboxes`, `/api/agents`,
`/api/automation-packages`. Existing `/api/text` URLs remain compatible. Schema
3 is unchanged; new records and optional fields are additive. Separate
provider/container/tool/preparation/workflow lanes keep coordination away from
local inference. Known failed tasks can be retried explicitly; uncertain
external effects cannot.
