"""Bounded streaming API calls with no redirects, proxy inheritance or retries."""

import ipaddress
import json
import socket
import threading
import time
from contextlib import contextmanager

import httpx

from servus.core.config import Cancelled, OutcomeUnknown, UserError
from servus.infrastructure.providers.endpoint import validate_endpoint
from servus.infrastructure.web.trust import secure_context

MAX_EVENT = 512 * 1024
MAX_OUTPUT = 2 * 1024 * 1024
REPLY_SECONDS = 600
# Reasoning models can stay silent for a while before their first word.
SILENCE_SECONDS = 180
STOPPED = "Stopped. The text so far is kept. The service may still charge for this reply."


def response_items(messages):
    """Chat messages in the item format of the OpenAI Responses API."""
    items = []
    for message in messages:
        if message["role"] == "tool":
            items.append(
                {
                    "type": "function_call_output",
                    "call_id": message["tool_call_id"],
                    "output": message["content"],
                }
            )
            continue
        if message.get("content"):
            items.append({"role": message["role"], "content": message["content"]})
        for call in message.get("tool_calls") or []:
            items.append({"type": "function_call", "call_id": call["id"], **call["function"]})
    return items


def rejection_detail(response, key):
    """The service's own short explanation of a refused request, without the key."""
    try:
        body = b"".join(response.iter_bytes())[:20000]
        error = json.loads(body)
        error = error[0] if isinstance(error, list) and error else error
        detail = error.get("error", error)
        text = detail.get("message") if isinstance(detail, dict) else detail
        text = " ".join(str(text or "").replace(key, "[key]").split())
        return text[:300]
    except Exception:
        return ""


@contextmanager
def closes_when_cancelled(context, response):
    """A silent connection must not make Stop wait for the next byte."""
    done = threading.Event()

    def watch():
        cancel = getattr(context, "cancel", None)
        while cancel is not None and not done.wait(0.2):
            if cancel.is_set():
                response.close()
                return

    watcher = threading.Thread(target=watch, daemon=True)
    watcher.start()
    try:
        yield
    finally:
        done.set()


def stream_events(response, context, started):
    """Decode SSE incrementally, bounding even unterminated lines and comments."""
    pending = bytearray()
    data = []
    event_bytes = 0
    for chunk in response.iter_bytes():
        for offset in range(0, len(chunk), 8192):
            context.check()
            if time.monotonic() - started > REPLY_SECONDS:
                raise OutcomeUnknown(
                    "The provider exceeded the ten-minute reply limit. Partial text is kept; provider billing may continue."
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
            verify=secure_context(),
            timeout=httpx.Timeout(30, connect=15, read=SILENCE_SECONDS),
            follow_redirects=False,
            trust_env=False,
        )

    def models(self, connection, key):
        return sorted({row["id"] for row in self.catalogue(connection, key)})[:500]

    def catalogue(self, connection, key):
        """Every model the key can use, as the service describes it."""
        # Anthropic lists twenty models at a time unless asked for more.
        anthropic = connection["endpoint"].startswith("https://api.anthropic.com/")
        url, headers, extensions = self.request_target(
            connection, "/models?limit=1000" if anthropic else "/models"
        )
        headers["Authorization"] = "Bearer " + key
        if anthropic:
            headers["anthropic-version"] = "2023-06-01"
        try:
            with (
                self.client() as client,
                client.stream("GET", url, headers=headers, extensions=extensions) as response,
            ):
                self.check_status(response.status_code, generation=False)
                body = bytearray()
                for chunk in response.iter_bytes():
                    body.extend(chunk)
                    if len(body) > 8 * 1024 * 1024:
                        raise UserError("The provider returned too many model details.")
                data = json.loads(body)
            return [
                row
                for row in (data if isinstance(data, list) else data.get("data") or [])
                if isinstance(row, dict) and isinstance(row.get("id"), str) and 0 < len(row["id"]) <= 200
            ]
        except UserError:
            raise
        except Exception:
            raise UserError(
                "Could not verify this connection. Check its address, API key and network access."
            ) from None

    @staticmethod
    def check_status(status, *, generation, detail=""):
        if 200 <= status < 300:
            return
        detail = f" The service says: {detail}" if detail else ""
        if status in {401, 403}:
            raise UserError(
                "This API key was not accepted. Check the key in Models > Cloud AI." + detail
            )
        if status == 429:
            raise UserError(
                "The service's rate or credit limit was reached. Check your account there, or try again later."
                + detail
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
            f"The service did not accept the request (HTTP {status}). Try another of its models." + detail
        )

    def stream(self, connection, model, key, messages, settings, context, on_text, tools=()):
        native = connection["kind"] == "openai"
        body = {"model": model["remote_model_id"], "stream": True}
        if native:
            body.update(
                input=response_items(messages), max_output_tokens=settings["max_tokens"], store=False
            )
            if tools:
                body["tools"] = [{"type": "function", **t["function"], "strict": False} for t in tools]
        else:
            body.update(
                messages=messages, max_tokens=settings["max_tokens"], stream_options={"include_usage": True}
            )
            if tools:
                body["tools"] = list(tools)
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
                ) as response, closes_when_cancelled(context, response):
                    detail = (
                        rejection_detail(response, key) if 400 <= response.status_code < 500 else ""
                    )
                    self.check_status(response.status_code, generation=True, detail=detail)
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
                                        identity = output.get("call_id") or f"call_{len(calls)}"
                                        calls[identity] = {
                                            "id": identity,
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
                                delta = choice.get("delta") or {}
                                text += delta.get("content") or ""
                                for item in delta.get("tool_calls") or []:
                                    call = calls.setdefault(
                                        str(item.get("index", 0)), {"id": "", "name": "", "arguments": ""}
                                    )
                                    call["id"] = item.get("id") or call["id"]
                                    fn = item.get("function") or {}
                                    call["name"] += fn.get("name") or ""
                                    call["arguments"] += fn.get("arguments") or ""
                        if len(text.encode("utf-8")) + len(json.dumps(calls)) > MAX_OUTPUT or len(calls) > 16:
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
            for index, call in enumerate(calls.values()):
                call["id"] = call["id"] or f"call_{index}"
            return {
                "content": text,
                "tool_calls": list(calls.values()),
                "usage": usage,
                "request_id": request_id,
                "seconds": round(time.monotonic() - started, 3),
            }
        except Cancelled:
            if dispatched:
                raise OutcomeUnknown(STOPPED) from None
            raise
        except UserError:
            raise
        except Exception:
            if dispatched:
                stopped = getattr(getattr(context, "cancel", None), "is_set", lambda: False)()
                raise OutcomeUnknown(
                    STOPPED
                    if stopped
                    else "The connection to the service broke off. The text so far is kept. The service may still charge for this reply."
                ) from None
            raise UserError("The provider could not be reached. Check its connection settings.") from None
