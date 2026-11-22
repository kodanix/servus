"""Short-lived MCP sessions; commands are never interpolated into a shell."""

import asyncio
import os
from contextlib import AsyncExitStack

import httpx2
from mcp import Client
from mcp.client.stdio import StdioServerParameters, stdio_client
from mcp.client.streamable_http import streamable_http_client

from servus.core.config import UserError


async def exchange(record, tool=None, arguments=None):
    async with asyncio.timeout(90), AsyncExitStack() as stack:
        if record["transport"] == "http":
            headers = {}
            if record.get("token_env"):
                token = os.environ.get(record["token_env"])
                if not token:
                    raise UserError(
                        "The configured token environment variable is not set in the Servus process."
                    )
                headers["Authorization"] = "Bearer " + token
            http = await stack.enter_async_context(
                httpx2.AsyncClient(headers=headers, timeout=httpx2.Timeout(15, read=60))
            )
            transport = streamable_http_client(record["url"], http_client=http, max_sse_event_size=512 * 1024)
        else:
            # Only the SDK's minimal default environment is inherited. Never log server stderr into chat.
            log = stack.enter_context(open(os.devnull, "w"))
            transport = stdio_client(
                StdioServerParameters(command=record["command"], args=record["args"], cwd=record.get("cwd")),
                errlog=log,
            )
        client = await stack.enter_async_context(Client(transport))
        if tool is None:
            result = await client.list_tools()
            return [t.model_dump(mode="json", by_alias=True, exclude_none=True) for t in result.tools[:100]]
        result = await client.call_tool(tool, arguments or {})
        return result.model_dump(mode="json", by_alias=True, exclude_none=True)


def communicate(record, tool=None, arguments=None):
    try:
        return asyncio.run(exchange(record, tool, arguments))
    except UserError:
        raise
    except Exception as exc:
        # Exception messages can contain URL credentials or server-returned secrets.
        raise UserError(
            "The MCP server could not finish. Check its endpoint/command and environment, then reconnect. The request timed out or the server returned an error."
        ) from exc
