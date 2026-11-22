"""Bounded streaming API calls with no redirects, proxy inheritance or retries."""

import ipaddress
import json
import socket
import time

import httpx

from servus.core.config import Cancelled, OutcomeUnknown, UserError
from servus.infrastructure.providers.endpoint import validate_endpoint

MAX_EVENT = 512 * 1024
MAX_OUTPUT = 2 * 1024 * 1024


def stream_events(response, context, started):
    """Decode SSE incrementally, bounding even unterminated lines and comments."""
    pending = bytearray()
    data = []
    event_bytes = 0
    for chunk in response.iter_bytes():
        for offset in range(0, len(chunk), 8192):
            context.check()
            if time.monotonic() - started > 180:
                raise OutcomeUnknown(
                    "The provider exceeded the three-minute reply limit. Partial text is kept; provider billing may continue."
                )
            pending.extend(chunk[offset : offset + 8192])
            while (end := pending.find(b"\n")) >= 0:
                line = bytes(pending[:end]).rstrip(b"\r")
                del pending[: end + 1]
                event_bytes += len(line)
                if event_bytes > MAX_EVENT:
                    raise OutcomeUnknown(
                        "The provider sent an oversized stream event. The connection was stopped."
                    )
                if line.startswith(b"data:"):
                    data.append(line[5:].lstrip(b" "))
                if not line:
                    payload = b"\n".join(data)
                    data, event_bytes = [], 0
                    if payload:
                        yield payload.decode("utf-8")
            if event_bytes + len(pending) > MAX_EVENT:
                raise OutcomeUnknown(
                    "The provider sent an oversized stream event. The connection was stopped."
                )


def usage_fields(value):
    if not isinstance(value, dict):
        return {}
    result = {}
    for dest, keys in (
        ("input_tokens", ("input_tokens", "prompt_tokens")),
        ("output_tokens", ("output_tokens", "completion_tokens")),
    ):
        number = next((value[k] for k in keys if k in value), None)
        if isinstance(number, int) and not isinstance(number, bool) and 0 <= number <= 10**10:
            result[dest] = number
    return result


class ProviderHTTP:
    def __init__(self, transport=None):
        self.transport = transport

    def request_target(self, connection, suffix):
        endpoint = validate_endpoint(
            connection["kind"], connection["endpoint"], connection.get("local_endpoint", False), resolve=False
        )
        url = httpx.URL(endpoint + suffix)
        headers, extensions = {}, {}
        if not connection.get("local_endpoint") and self.transport is None:
            try:
                addresses = sorted(
                    {
                        info[4][0]
                        for info in socket.getaddrinfo(url.host, url.port or 443, type=socket.SOCK_STREAM)
                    }
                )
                if not addresses or any(not ipaddress.ip_address(value).is_global for value in addresses):
                    raise UserError("The provider endpoint resolved to a non-public address.")
            except OSError:
                raise UserError("The provider address could not be resolved.") from None
            # Connect to the validated IP itself; retain hostname for TLS verification.
            headers["Host"] = url.netloc.decode("ascii")
            extensions["sni_hostname"] = url.host
            url = url.copy_with(host=addresses[0])
        return url, headers, extensions

    def client(self):
        return httpx.Client(
            transport=self.transport,
            timeout=httpx.Timeout(30, connect=10, read=5),
            follow_redirects=False,
            trust_env=False,
        )

    def models(self, connection, key):
        url, headers, extensions = self.request_target(connection, "/models")
        headers["Authorization"] = "Bearer " + key
        try:
            with (
                self.client() as client,
                client.stream("GET", url, headers=headers, extensions=extensions) as response,
            ):
                self.check_status(response.status_code, generation=False)
                body = bytearray()
                for chunk in response.iter_bytes():
                    body.extend(chunk)
                    if len(body) > 2 * 1024 * 1024:
                        raise UserError("The provider returned too many model details.")
                data = json.loads(body)
            return sorted(
                {
                    row["id"]
                    for row in data.get("data", [])
                    if isinstance(row, dict) and isinstance(row.get("id"), str) and 0 < len(row["id"]) <= 200
                }
            )[:500]
        except UserError:
            raise
        except Exception:
            raise UserError(
                "Could not verify this connection. Check its address, API key and network access."
            ) from None

    @staticmethod
    def check_status(status, *, generation):
        if 200 <= status < 300:
            return
        if status in {401, 403}:
            raise UserError(
                "The provider rejected this key or model access. Reconnect it in Models > Providers."
            )
        if status == 429:
            raise UserError(
                "The provider's rate or credit limit was reached. Check its account and try again later."
            )
        if 300 <= status < 400:
            raise UserError(
                "The provider redirected the request. Configure the final API address; credentials are never forwarded."
            )
        if generation and status >= 500:
            raise OutcomeUnknown(
                "The provider failed after receiving the request. Its billing outcome is unknown; check provider usage before retrying."
            )
        raise UserError(
            f"The provider rejected the request (HTTP {status}). Check the model ID and supported parameters."
        )

    def stream(self, connection, model, key, messages, settings, context, on_text, tools=()):
        native = connection["kind"] == "openai"
        body = {"model": model["remote_model_id"], "stream": True}
        if native:
            body.update(input=messages, max_output_tokens=settings["max_tokens"], store=False)
            if tools:
                body["tools"] = [
                    {
                        "type": "function",
                        "name": t["name"],
                        "description": t["description"],
                        "parameters": t["arguments"],
                        "strict": False,
                    }
                    for t in tools
                ]
                body["parallel_tool_calls"] = False
        else:
            body.update(
                messages=messages, max_tokens=settings["max_tokens"], stream_options={"include_usage": True}
            )
            if tools:
                body["tools"] = [
                    {
                        "type": "function",
                        "function": {
                            "name": t["name"],
                            "description": t["description"],
                            "parameters": t["arguments"],
                        },
                    }
                    for t in tools
                ]
                body["parallel_tool_calls"] = False
        if model.get("temperature_supported"):
            body["temperature"] = settings.get("temperature", 0.7)
        url, headers, extensions = self.request_target(
            connection, "/responses" if native else "/chat/completions"
        )
        headers.update(
            Authorization="Bearer " + key, Accept="text/event-stream", **{"Accept-Encoding": "identity"}
        )
        text, usage, calls, finished = "", {}, {}, False
        request_id = None
        started = time.monotonic()
        dispatched = False
        try:
            context.check()
            with self.client() as client:
                dispatched = True
                with client.stream(
                    "POST", url, headers=headers, extensions=extensions, json=body
                ) as response:
                    self.check_status(response.status_code, generation=True)
                    request_id = response.headers.get("x-request-id", "")[:200] or None
                    for payload in stream_events(response, context, started):
                        if payload == "[DONE]":
                            finished = not native
                            break
                        event = json.loads(payload)
                        if native:
                            kind = event.get("type")
                            if kind == "response.output_text.delta":
                                text += event.get("delta", "")
                            elif kind == "response.completed":
                                result = event.get("response", {})
                                usage = usage_fields(result.get("usage"))
                                for output in result.get("output", []):
                                    if output.get("type") == "function_call":
                                        calls[output.get("call_id", "0")] = {
                                            "name": output.get("name"),
                                            "arguments": output.get("arguments", ""),
                                        }
                                    elif not text and output.get("type") == "message":
                                        text = "".join(
                                            c.get("text", "")
                                            for c in output.get("content", [])
                                            if c.get("type") == "output_text"
                                        )
                                finished = True
                            elif kind in {"response.failed", "error", "response.incomplete"}:
                                raise OutcomeUnknown(
                                    "The provider did not complete its reply. Partial output is kept; inspect usage before retrying."
                                )
                        else:
                            usage.update(usage_fields(event.get("usage")))
                            for choice in event.get("choices", []):
                                delta = choice.get("delta", {})
                                text += delta.get("content") or ""
                                for item in delta.get("tool_calls", []):
                                    call = calls.setdefault(
                                        str(item.get("index", 0)), {"name": "", "arguments": ""}
                                    )
                                    fn = item.get("function", {})
                                    call["name"] += fn.get("name") or ""
                                    call["arguments"] += fn.get("arguments") or ""
                        if len(text.encode("utf-8")) + len(json.dumps(calls)) > MAX_OUTPUT or len(calls) > 1:
                            raise OutcomeUnknown(
                                "The provider exceeded the reply or tool-call limit. No tool was executed."
                            )
                        on_text(text, usage)
                        if native and finished:
                            break
            if not finished:
                raise OutcomeUnknown(
                    "The provider stream ended before completion. Partial text is kept; check usage before retrying."
                )
            tool = None
            if calls:
                call = next(iter(calls.values()))
                arguments = json.loads(call["arguments"])
                if not isinstance(arguments, dict) or call["name"] not in {t["name"] for t in tools}:
                    raise OutcomeUnknown(
                        "The provider returned an invalid tool call. No tool was executed; check its usage before retrying."
                    )
                tool = {"tool": call["name"], "arguments": arguments}
            return {
                "content": text,
                "tool": tool,
                "usage": usage,
                "request_id": request_id,
                "seconds": round(time.monotonic() - started, 3),
            }
        except Cancelled:
            if dispatched:
                raise OutcomeUnknown(
                    "Stopped after the provider received the request. Partial text is kept; its billing outcome is unknown. Check provider usage before retrying."
                ) from None
            raise
        except UserError:
            raise
        except Exception:
            if dispatched:
                raise OutcomeUnknown(
                    "The provider connection was interrupted. Partial text is kept and the billing outcome is unknown; do not retry blindly."
                ) from None
            raise UserError("The provider could not be reached. Check its connection settings.") from None
