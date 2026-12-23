"""GGUF text generation and assistant decisions through a managed llama.cpp server."""

import json
import os
import time
from types import SimpleNamespace

import httpx
import psutil

from servus.core.config import UserError
from servus.core.model_execution import allocation_options
from servus.infrastructure.llama_cpp.process import LlamaServer
from servus.infrastructure.persistence.resource_settings import ResourceSettings
from servus.modules.assistant.context import OUTPUT_RESERVE, fit_conversation
from servus.modules.chat.context import prepare_context
from servus.modules.chat.memory import plan_context
from servus.modules.chat.schemas import GgufSettings


def add_call_delta(calls, item):
    """Merge one streamed OpenAI-style tool call fragment and return its size."""
    function = item.get("function") or {}
    call = calls.setdefault(item.get("index", 0), {"id": "", "name": "", "arguments": ""})
    call["id"] = item.get("id") or call["id"]
    call["name"] += function.get("name") or ""
    call["arguments"] += function.get("arguments") or ""
    return len(function.get("arguments") or "")


class GgufEngine:
    def __init__(self, store):
        self.store = store
        self.server = LlamaServer(store.settings.data_dir)
        self.loaded_id = self.signature = None
        self.config = self.memory_plan = None

    def unload(self):
        self.server.close()
        self.loaded_id = self.signature = None

    def load(self, record, context, options=None):
        policy = ResourceSettings(self.store).policy()
        config = GgufSettings.model_validate(record.get("runtime_config", {})).model_dump()
        threads = policy.threads(os.cpu_count() or 1)
        if policy.level != "low":
            # Answers are written about twice as fast when every real core takes part.
            threads = max(threads, psutil.cpu_count(logical=False) or 1)
        config["threads"] = min(config["threads"] or threads, threads)
        config["context_window"] = min(config["context_window"], record.get("context_window", 131072))
        options = options if options is not None else record.get("context_options")
        allocation = allocation_options(options) if options else None
        signature = (record["id"], json.dumps([config, allocation, policy.level], sort_keys=True))
        if self.signature != signature:
            self.unload()
            self.memory_plan = None
            if options:
                context.update(1, "Calculating context from available memory")
                self.memory_plan = plan_context(record, options, self.store.settings.data_dir, policy=policy)
                self.memory_plan["allocation"] = allocation
                config.update({key: self.memory_plan[key] for key in ("context_window", "gpu_layers")})
            context.update(1, "Starting the model")
            self.server.start(record, config, context)
            self.loaded_id, self.signature = record["id"], signature
            self.config = config
        return self.config

    def apply_chat_template(self, messages, tools=None, **kwargs):
        request = {"messages": messages, "chat_template_kwargs": {"enable_thinking": False}}
        if tools:
            request["tools"] = tools
        prompt = self.server.post("/apply-template", request)["prompt"]
        tokens = self.server.post("/tokenize", {"content": prompt, "add_special": True})["tokens"]
        return {"input_ids": SimpleNamespace(shape=(1, len(tokens))), "messages": messages}

    def generate(self, messages, max_tokens, temperature, context, on_update, usage, *, tools=None):
        started, first, updated = time.monotonic(), None, 0
        content, count, finish = "", 0, "stop"
        calls = {}
        received = reported_received = 0
        progress_updated = 0
        prompt_done = -1
        payload = {
            "messages": messages,
            "max_tokens": max_tokens,
            "temperature": temperature,
            "stream": True,
            "stream_options": {"include_usage": True},
            "return_progress": True,
            "cache_prompt": True,
            "reasoning_budget": 0,
            "chat_template_kwargs": {"enable_thinking": False},
        }
        if tools:
            # llama.cpp renders these with the model's own template and parses its native calls.
            payload.update(tools=tools, tool_choice="auto", parallel_tool_calls=False)
        context.update(5, "Reading model context", inference_activity=True)
        try:
            with self.server.client.stream("POST", "/v1/chat/completions", json=payload) as response:
                self.server.check(response)
                for line in response.iter_lines():
                    context.check()
                    if len(line) > 512 * 1024 or received > 2 * 1024**2:
                        raise UserError("The GGUF runtime returned too much output.")
                    if not line.startswith("data: ") or line == "data: [DONE]":
                        continue
                    event = json.loads(line[6:])
                    if event.get("error"):
                        raise UserError("GGUF generation failed: " + str(event["error"])[:800])
                    prompt = event.get("prompt_progress") or {}
                    processed, total = prompt.get("processed", 0), prompt.get("total", 0)
                    if "cache" in prompt:
                        usage["prompt_cached_tokens"] = prompt["cache"]
                    if "processed" in prompt:
                        usage["prompt_processed_tokens"] = processed
                    if total and processed > prompt_done:
                        prompt_done = processed
                        context.update(
                            5, f"Reading context · {processed:,} / {total:,} tokens", inference_activity=True
                        )
                    tokens = event.get("usage") or {}
                    count = tokens.get("completion_tokens", count)
                    if "prompt_tokens" in tokens:
                        usage["input_tokens"] = tokens["prompt_tokens"]
                    cached = (tokens.get("prompt_tokens_details") or {}).get("cached_tokens")
                    if cached is not None:
                        usage["prompt_cached_tokens"] = cached
                    for choice in event.get("choices", []):
                        details = choice.get("delta", {})
                        delta = details.get("content") or ""
                        received += len(delta) + len(details.get("reasoning_content") or "")
                        for item in details.get("tool_calls") or []:
                            received += add_call_delta(calls, item)
                        if delta:
                            first = first if first is not None else time.monotonic() - started
                            content += delta
                        finish = choice.get("finish_reason") or finish
                    if received > reported_received and time.monotonic() - progress_updated >= 1:
                        context.update(
                            5,
                            f"{'Preparing action' if calls else 'Writing reply'} · {received:,} characters received",
                            inference_activity=True,
                        )
                        progress_updated = time.monotonic()
                        reported_received = received
                    if time.monotonic() - updated > 0.12:
                        on_update(content, usage)
                        updated = time.monotonic()
        except httpx.HTTPError as exc:
            raise UserError(
                "The model stopped responding. Try again, or choose a smaller model."
            ) from exc
        context.check()
        on_update(content, usage)
        elapsed = time.monotonic() - started
        return {
            "content": content,
            **({"tool_calls": list(calls.values())} if calls else {}),
            **usage,
            "output_tokens": count,
            "seconds": round(elapsed, 3),
            "first_token_seconds": round(first, 3) if first is not None else None,
            "tokens_per_second": round(count / elapsed, 2) if elapsed else None,
            "decode_tokens_per_second": round((count - 1) / (elapsed - first), 2)
            if first is not None and count > 1 and elapsed > first
            else None,
            "finish_reason": finish,
        }

    def reply(self, record, snapshot, settings, context, on_update):
        start = time.monotonic()
        config = self.load(record, context, settings if "context_mode" in settings else None)
        load_seconds = time.monotonic() - start
        inputs, usage = prepare_context(
            self,
            snapshot,
            config["context_window"]
            if settings.get("context_mode") == "auto"
            else min(config["context_window"], settings["context_window"]),
            settings["max_tokens"],
        )
        usage["context_plan"] = self.memory_plan
        usage["context_window"] = config["context_window"]
        context.update(5, "Writing reply")
        return {
            **self.generate(
                inputs["messages"], settings["max_tokens"], settings["temperature"], context, on_update, usage
            ),
            "load_seconds": round(load_seconds, 3),
        }

    def warm(self, record, options, context):
        """Read the fixed instructions and tool list once, so the first message is answered quickly.

        llama.cpp keeps this prefix; a later request only has to read what comes after it.
        """
        self.load(record, context, options)
        prefix = record.get("warmup")
        if not prefix:
            return
        context.update(5, "Getting ready", inference_activity=True)
        messages = [*prefix["messages"], {"role": "user", "content": "hi"}]
        try:
            self.generate(messages, 1, 0, context, lambda *_: None, {}, tools=prefix["tools"])
        except UserError:
            # Only a head start. The real request reports a real problem.
            pass

    def converse(self, record, messages, tools, context, on_update):
        """One assistant turn: streamed text, native tool calls, or both."""
        options = record.get("context_options") or {}
        config = self.load(record, context, options if "context_mode" in options else None)
        window = config["context_window"]
        reserve = min(max(OUTPUT_RESERVE, options.get("max_tokens", 0)), window // 3)
        fitted, usage = fit_conversation(
            messages,
            lambda turns: self.apply_chat_template(turns, tools)["input_ids"].shape[-1],
            window,
            reserve,
            compact=options.get("auto_compact", True),
        )
        usage["context_plan"] = self.memory_plan
        context.update(5, "Thinking", assistant_context=usage)
        return self.generate(
            fitted, reserve, options.get("temperature", 0.3), context, on_update, {}, tools=tools
        )
