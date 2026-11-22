# Servus MCP server

[All guides](README.md) · [Home](../README.md)

Servus includes an MIT-licensed MCP integration using the official **Python SDK
2.3.0**, pinned in `pyproject.toml` and `requirements.lock`. It exposes the same
validated application tools as the local assistant, with three resources and a
reusable prompt. It uses **stateless Streamable HTTP** at:

```text
http://127.0.0.1:7865/mcp/
```

The trailing slash is intentional. The server runs inside the app process and
stops when Servus stops. It starts **disabled**. It is separate from the
per-chat Assistant mode switch; external clients can operate the app when MCP is
enabled even if all chat switches are off.

<details>
<summary>On this page</summary>

- [Connect a local client](#connect-a-local-client)
- [Official Python client example](#official-python-client-example)
- [Tool reference](#tool-reference)
- [Implementation and maintenance](#implementation-and-maintenance)

</details>

## Connect a local client

1. Start Servus and open **Text → MCP & tools**.
2. Choose **Create access token** (or **Replace token**). Copy the new token
   while the dialog is open. Servus displays it once and stores only its SHA-256
   hash. It is not saved in browser storage.
3. Enable **MCP server**.
4. Configure a trusted local MCP client for Streamable HTTP with the URL above
   and the HTTP header `Authorization: Bearer <your token>`. Client
   configuration field names differ; use the client's documented HTTP/headers
   settings.
5. Discover tools/resources/prompts. Start with `workspace_info` and
   `list_models`.

Replacing the token invalidates the old token for subsequent requests. Disabling
MCP rejects subsequent requests; it does **not** undo completed actions or
cancel already submitted jobs. Use `cancel_job` or the relevant app page to stop
work. The token grants all exposed tools; there are no per-tool scopes or remote
OAuth flow. Keep the app on loopback. The regular UI API remains a single-user
local interface, not an authenticated public service.

The app rejects browser Origin headers on MCP, including requests from arbitrary
web pages. Connect with a local client that supports headers, not browser
JavaScript. Invalid/missing tokens return HTTP 401; disabled MCP and
browser-origin requests return 403. Host checks admit localhost/127.0.0.1;
requests are limited to 512 KiB by the transport.

## Official Python client example

This example uses the same `mcp==2.3.0` installed by Servus. Read the token from
an environment variable rather than committing it into a configuration file. Run
in the Servus environment, after setting `SERVUS_MCP_TOKEN` locally:

```python
import asyncio
import os

import httpx2
from mcp import Client
from mcp.client.streamable_http import streamable_http_client


async def main():
    async with httpx2.AsyncClient(
        headers={"Authorization": "Bearer " + os.environ["SERVUS_MCP_TOKEN"]},
        timeout=httpx2.Timeout(30, read=300),
    ) as http:
        transport = streamable_http_client(
            "http://127.0.0.1:7865/mcp/", http_client=http
        )
        async with Client(transport) as client:
            tools = await client.list_tools()
            print([tool.name for tool in tools.tools])
            result = await client.call_tool("list_models", {"type": "all"})
            if result.is_error:
                raise RuntimeError(result.structured_content)
            print(result.structured_content)
            print(await client.read_resource("servus://guide"))


asyncio.run(main())
```

The SDK handles initialization and protocol negotiation. Both an actual 2.3.0
client connection and JSON-RPC requests using protocol `2025-06-18` were tested.
Use the SDK instead of copying old SSE transport examples: this endpoint is
Streamable HTTP, with JSON responses and no persisted MCP session requirement.
MCP progress notifications and subscriptions are not implemented; poll jobs
explicitly.

## Tool reference

Discover the authoritative schemas through `tools/list` or `servus://tools`. The
checked-in [JSON catalogue](mcp-tools.json) contains every field, bound, enum,
default and nested schema. The app UI shows names and descriptions under MCP &
tools. Inputs reject unknown top-level fields; nested generation/training
settings use strict schemas as well. Tools use actual catalogue IDs, never
display names in ID fields.

| Area             | Tools                                                                                                              | Behavior                                                                                                                                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workspace        | `workspace_info`                                                                                                   | Device, supported families, training availability, limits and active jobs.                                                                                                                                                  |
| Web              | `web_search`, `web_read`, `download_file`                                                                          | Public search/page text and project-owned download jobs. Private networks are blocked. Browser and screenshot sessions require an in-app actor and are excluded from incoming MCP discovery. See [web tools](web-tools.md). |
| Insights         | `workspace_insights`                                                                                               | Current hardware guidance, recorded usage and cached storage totals; does not start a scan.                                                                                                                                 |
| Models           | `list_models`, `search_models`, `inspect_model`                                                                    | Local models or Hugging Face metadata, compatibility, size and declared license.                                                                                                                                            |
| Import           | `import_model`, `import_local_model`                                                                               | Queue supported image/text model imports. Return a job. No token argument or remote code execution.                                                                                                                         |
| Organization     | `refresh_model_labels`, `organize_model`                                                                           | Refresh detected image-model labels or replace custom labels/collections without moving weights.                                                                                                                            |
| Projects         | `list_projects`, `create_project`, `update_project`                                                                | Create, rename, archive or restore projects. A new project's parent is the configured projects folder.                                                                                                                      |
| Image settings   | `configure_project`, `generate_images`                                                                             | Save a project's generation draft or submit generation with explicit settings.                                                                                                                                              |
| Outputs          | `list_outputs`, `favorite_output`                                                                                  | Read metadata and update favorites.                                                                                                                                                                                         |
| Deletion         | `request_project_deletion`                                                                                         | Prepare a one-hour request and preservation preview; human confirmation in the app is required.                                                                                                                             |
| Workflows        | `list_workflows`, `create_image_workflow`, `save_workflow`, `preview_workflow`, `run_workflow`, `archive_workflow` | Typed graph creation, validation, persistence, execution and archive. Saving does not run a flow.                                                                                                                           |
| Jobs             | `list_jobs`, `get_job`, `cancel_job`                                                                               | Recent jobs, progress/results, cooperative cancellation.                                                                                                                                                                    |
| Datasets         | `list_datasets`, `import_dataset`, `update_captions`                                                               | Project-owned image copies and captions by image ID.                                                                                                                                                                        |
| Training         | `start_training`, `list_training_runs`, `get_training_run`                                                         | Existing SD/SDXL LoRA training service, settings and results.                                                                                                                                                               |
| Chat             | `configure_this_chat`                                                                                              | Only usable by the in-app assistant for its own future replies. MCP returns a tool error because it has no chat context.                                                                                                    |
| Model extensions | `list_extension_tools`, `call_extension_tool`                                                                      | In-app assistant only, using the active model's assigned/allowed connections. Incoming MCP has no model context and cannot delegate.                                                                                        |

`configure_project` replaces the saved draft with the supplied
settings/defaults; it is not a partial merge. `organize_model` replaces custom
label/collection lists. Inspect existing records first when preserving values.
`save_workflow` with a workflow ID replaces that definition after validation.
Tool annotations identify read-only/network operations and potentially
destructive updates, but enforcement lives in the domain service, not in
annotations.

### Example: save a connected image workflow

After resolving real project/model IDs from `list_projects` and `list_models`,
call:

```json
{
  "name": "create_image_workflow",
  "arguments": {
    "name": "Mountain studies",
    "project_id": "<existing-project-id>",
    "model_id": "<installed-image-model-id>",
    "prompts": ["A mountain lake at sunrise", "A forest in autumn"],
    "aspect": "landscape",
    "quality": "best",
    "count": 1,
    "seed": 42,
    "favorite": true,
    "request_id": "mountain-flow-001"
  }
}
```

The result contains the saved workflow and validated preview. The graph is
prompts → generate → favorites. It does not generate images. To execute, call
`run_workflow` with the returned workflow ID and a new request ID, then poll its
job. “Best” is the app's highest preset, not a measured quality guarantee. Full
graphs can use the node kinds listed in `save_workflow`'s description and
schema.

### Jobs, results and retries

Tools return both JSON text and MCP `structuredContent`. Dictionary results are
returned directly; lists use `{"items": [...]}` in structured content.
Validation/domain failures return `isError: true` with an error message.
Protocol errors use JSON-RPC errors. Never treat a queued operation as complete.

Imports and direct generation return a job object (`id`, `status`, `kind`,
progress/message). Workflow/training starts return a run containing `job_id`.
Poll `get_job` until `completed`, `failed` or `cancelled`; completed jobs
contain `result`. A cancel request is cooperative and already saved outputs
remain. Deletion requests return `confirmation_required`, `approval_id` and a
preview; no tool can approve them.

Mutating calls accept optional `request_id` (up to 100 characters). Retrying the
same successful call and arguments with the same key returns the original result
without repeating the mutation. Reusing the key for different arguments returns
an error. MCP keys share the MCP actor namespace, so choose unique keys across
clients. A job that later fails still has its original submission cached; use a
**new** key to submit another attempt. This is persisted retry protection, not a
transactional exactly-once guarantee across a crash between a filesystem side
effect and catalogue persistence. Read operations are not cached.

### Resources and prompt

| URI/name                | Content                                                                                                                       |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `servus://workspace`    | JSON capabilities and active jobs.                                                                                            |
| `servus://tools`        | Full tool catalogue and input schemas.                                                                                        |
| `servus://guide`        | Markdown operating guide and boundaries.                                                                                      |
| Prompt `image_workflow` | Required `goal` string, 1–8,000 characters. Guides installed-model discovery and flow setup; execution only if the user asks. |

There is no resource or tool exposing other chat transcripts, access tokens,
arbitrary file reads, shell commands or package installation. Model downloads
contact Hugging Face. For a gated repository, supply authorization through the
normal model-import UI or an existing Hub login/environment, not through
chat/MCP tool arguments.

## Implementation and maintenance

Everyday work adds `search_project_documents`, `list_saved_tasks`, `save_task`,
`run_saved_task`, `read_task_result`, `search_repository` and
`propose_repository_patch`. Document search in Chat is restricted to the current
message's explicitly attached files. Project agents are restricted to their
assigned project. Incoming authenticated MCP retains its existing
application-wide grant. Code search and proposals require the selected,
assistant-enabled workspace; proposals remain unapplied for review. Task runs
use previously authorized inputs and expose durable status/results. See
[Tasks](tasks.md), [documents](documents.md) and
[developer projects](developer-projects.md).

`modules/assistant/tools.py` owns tool dispatch and audit records; `schemas.py`,
`workspace_tools.py`, `web_tools.py` and `everyday_tools.py` define adapters and
bounded inputs. The MCP adapter owns protocol adaptation and authentication.
`app/` mounts the endpoint and manages the SDK session. The local assistant uses
the same service operations. Tests exercise real JSON-RPC
discovery/calls/authentication plus controlled job/engine behavior in disposable
stores.

To add a tool: define bounded inputs, register a domain handler and description,
set mutation/network flags and accurate MCP annotations, add a behavior test,
then run `python scripts/generate-mcp-tools.py` to regenerate
`docs/mcp-tools.json` from an isolated application. Do not put UI approval
tokens or secrets into model-visible arguments. Deletion confirmation must
remain outside the MCP catalogue. Extend the permission model explicitly before
adding new destructive capabilities.

Current scope is a trusted single-user local desktop. One process owns the data
directory. No public hosting, multi-user isolation, OAuth, remote MCP client
management, filesystem sandbox or arbitrary automation language is provided.
Jobs/actions and failed operations remain reviewable locally; there is no
transactional rollback. See [architecture](architecture.md),
[validation](validation.md) and [licensing](open-source.md).

Official references:
[SDK ASGI integration](https://github.com/modelcontextprotocol/python-sdk/blob/v2.3.0/docs/run/asgi.md),
[low-level server](https://github.com/modelcontextprotocol/python-sdk/blob/v2.3.0/docs/advanced/low-level-server.md),
[client transports](https://github.com/modelcontextprotocol/python-sdk/blob/v2.3.0/docs/client/transports.md),
[protocol versions](https://github.com/modelcontextprotocol/python-sdk/blob/v2.3.0/docs/protocol-versions.md).
