"""Official MCP 2.3 transport. The domain tool service owns validation and effects."""

import hashlib
import json
from contextvars import ContextVar

import anyio
from mcp import types
from mcp.server import Server
from mcp.server.transport_security import TransportSecuritySettings
from starlette.datastructures import Headers
from starlette.responses import JSONResponse

from servus import __version__
from servus.core.config import UserError

MCP_PRINCIPAL = ContextVar("servus_mcp_principal", default=None)

GUIDE = """# Servus application tools
This is a local model workspace, not a general computer or shell server.
Inspect workspace_info and list_models/list_projects before choosing IDs.
Model imports, generation, workflows and training return jobs. Use get_job until status is completed;
do not report queued work as finished. Tool retries can provide request_id for idempotent mutations.
create_image_workflow saves a connected prompts -> generation -> optional favorites graph, without running it.
Only run a workflow when the user asked for execution. Best quality is a preset, not a quality guarantee.
Project deletion is a request only. The human must confirm it in Servus; no MCP tool accepts that confirmation.
Public web_search, web_read and download_file are available. Downloads require a project_id and return jobs.
Private browser sessions and screenshots require an in-app chat or saved agent; incoming MCP has no session grant.
Other chat transcripts, access tokens, private network addresses, shell commands and host package installation are not exposed.
The endpoint requires an app-created Bearer token and opt-in MCP enablement. Keep it on loopback.
Read servus://tools for full tool schemas and servus://workspace for capabilities.
"""


def exposed(name):
    return (
        not name.startswith("browser_")
        and name not in {"read_screenshot", "open_workflow_workspace"}
        and (not name.startswith("workspace_") or name in {"workspace_info", "workspace_insights"})
    )


class MCPBoundary:
    """Pure ASGI guard: no cross-origin browser access, token exposure, or open endpoint."""

    def __init__(self, app, settings):
        self.app, self.settings = app, settings

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        headers = Headers(scope=scope)
        status = await anyio.to_thread.run_sync(self.settings.status)
        if not status["mcp_enabled"]:
            return await JSONResponse({"detail": "Enable MCP in Servus first."}, status_code=403)(
                scope, receive, send
            )
        if headers.get("origin"):
            return await JSONResponse(
                {"detail": "MCP browser-origin requests are not accepted. Use a local MCP client."},
                status_code=403,
            )(scope, receive, send)
        authorization = headers.get("authorization", "")
        authorized = authorization.startswith("Bearer ") and await anyio.to_thread.run_sync(
            self.settings.authorized, authorization[7:]
        )
        if not authorized:
            return await JSONResponse(
                {"detail": "A valid Servus MCP access token is required."},
                status_code=401,
                headers={"WWW-Authenticate": "Bearer"},
            )(scope, receive, send)
        principal = hashlib.sha256(authorization[7:].encode()).hexdigest()
        token = MCP_PRINCIPAL.set(principal)
        try:
            return await self.app(scope, receive, send)
        finally:
            MCP_PRINCIPAL.reset(token)


def build_mcp(tools, settings):
    async def list_tools(ctx, params):
        return types.ListToolsResult(
            tools=[
                types.Tool(
                    name=t.name,
                    description=t.description,
                    input_schema=t.schema.model_json_schema(),
                    annotations=types.ToolAnnotations(
                        read_only_hint=not t.mutates,
                        destructive_hint=t.name
                        in {
                            "update_project",
                            "configure_project",
                            "update_captions",
                            "save_workflow",
                            "organize_model",
                            "cancel_job",
                            "configure_this_chat",
                            "archive_workflow",
                        },
                        idempotent_hint=not t.mutates,
                        open_world_hint=t.network,
                    ),
                )
                for t in tools.tools.values()
                if exposed(t.name)
            ]
        )

    async def call_tool(ctx, params):
        try:
            principal = MCP_PRINCIPAL.get()
            if not principal:
                raise UserError("A verified MCP principal is required.")
            value = await anyio.to_thread.run_sync(
                lambda: tools.invoke(
                    params.name, params.arguments or {}, {"source": "mcp", "principal_id": principal}
                )
            )
            structured = value if isinstance(value, dict) else {"items": value}
            return types.CallToolResult(
                content=[types.TextContent(text=json.dumps(value, ensure_ascii=False))],
                structured_content=structured,
            )
        except UserError as exc:
            return types.CallToolResult(
                content=[types.TextContent(text=str(exc))],
                structured_content={"error": str(exc)},
                is_error=True,
            )

    resources = [
        ("servus://workspace", "Workspace status", "application/json"),
        ("servus://tools", "Tool reference", "application/json"),
        ("servus://guide", "Servus assistant guide", "text/markdown"),
    ]

    async def list_resources(ctx, params):
        return types.ListResourcesResult(
            resources=[types.Resource(uri=uri, name=name, mime_type=mime) for uri, name, mime in resources]
        )

    async def read_resource(ctx, params):
        uri = str(params.uri)
        if uri == "servus://workspace":
            text = json.dumps(await anyio.to_thread.run_sync(tools.workspace))
            mime = "application/json"
        elif uri == "servus://tools":
            text = json.dumps([item for item in tools.definitions() if exposed(item["name"])])
            mime = "application/json"
        elif uri == "servus://guide":
            text, mime = GUIDE, "text/markdown"
        else:
            from mcp.shared.exceptions import MCPError

            raise MCPError(-32602, "Unknown Servus resource")
        return types.ReadResourceResult(
            contents=[types.TextResourceContents(uri=uri, mime_type=mime, text=text)]
        )

    async def list_prompts(ctx, params):
        return types.ListPromptsResult(
            prompts=[
                types.Prompt(
                    name="image_workflow",
                    description="Plan and configure a local image workflow.",
                    arguments=[
                        types.PromptArgument(
                            name="goal",
                            description="Image subject, desired style and whether to run it.",
                            required=True,
                        )
                    ],
                )
            ]
        )

    async def get_prompt(ctx, params):
        goal = (params.arguments or {}).get("goal", "")
        if params.name != "image_workflow" or not goal or len(goal) > 8000:
            from mcp.shared.exceptions import MCPError

            raise MCPError(-32602, "Choose image_workflow and provide a goal of 1-8000 characters.")
        return types.GetPromptResult(
            description="Configure a compatible workflow using installed models first.",
            messages=[
                types.PromptMessage(
                    role="user",
                    content=types.TextContent(
                        text="Inspect workspace capabilities and installed image models. Choose a compatible project/model, "
                        "compose useful prompts and settings, then create and preview a connected image workflow. "
                        "Only execute it if this request asks to run it. User goal: " + goal
                    ),
                )
            ],
        )

    server = Server(
        "Servus",
        version=__version__,
        instructions=GUIDE,
        on_list_tools=list_tools,
        on_call_tool=call_tool,
        on_list_resources=list_resources,
        on_read_resource=read_resource,
        on_list_prompts=list_prompts,
        on_get_prompt=get_prompt,
    )
    app = server.streamable_http_app(
        streamable_http_path="/",
        json_response=True,
        stateless_http=True,
        max_request_body_size=512 * 1024,
        transport_security=TransportSecuritySettings(
            enable_dns_rebinding_protection=True, allowed_hosts=["127.0.0.1:*", "localhost:*", "testserver"]
        ),
    )
    return server, MCPBoundary(app, settings)
