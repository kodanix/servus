"""Offline Transformers inference, with cooperative cancellation and streamed text."""

import gc
import json
import re
import time

from servus.core.config import Cancelled, UserError
from servus.core.model_execution import allocation_options
from servus.infrastructure.persistence.resource_settings import ResourceSettings
from servus.modules.chat.context import prepare_context
from servus.modules.chat.memory import hardware_budget, plan_context
from servus.modules.models.text_imports import check_folder
from servus.runtime.engines.attention import attention_options, generation_memory_options, memory_attention

TOOL_CALL = re.compile(r"<tool_call>\s*(\{.*?\})\s*</tool_call>", re.S)


def split_tool_calls(text):
    """Separate the common <tool_call>{...}</tool_call> notation from readable text."""
    calls = []
    for match in TOOL_CALL.finditer(text):
        try:
            value = json.loads(match[1])
        except ValueError:
            continue
        if isinstance(value, dict) and isinstance(value.get("name"), str):
            arguments = value.get("arguments", value.get("parameters")) or {}
            calls.append(
                {
                    "id": f"call_{len(calls)}",
                    "name": value["name"],
                    "arguments": json.dumps(arguments, ensure_ascii=False),
                }
            )
    return TOOL_CALL.sub("", text).strip(), calls


class TextEngine:
    def __init__(self, store):
        self.store = store
        self.model = self.tokenizer = self.loaded_id = None
        self.context_plan = self.context_key = None

    def plan(self, record, options, context):
        if not options or "context_mode" not in options:
            return None
        policy = ResourceSettings(self.store).policy()
        key = (record["id"], json.dumps(allocation_options(options), sort_keys=True), policy.level)
        if key != self.context_key or self.loaded_id != record["id"]:
            self.unload()
            context.update(1, "Calculating context from available memory")
            import torch

            budgets = hardware_budget(options.get("memory_reserve_mb", 1024), policy=policy)
            if not torch.cuda.is_available():
                budgets = tuple({k: v for k, v in sample.items() if k == "Host"} for sample in budgets)
            self.context_plan = plan_context(
                record, options, self.store.settings.data_dir, budget_sample=budgets, policy=policy
            )
            self.context_plan["allocation"] = allocation_options(options)
            self.context_key = key
        return self.context_plan

    def unload(self):
        if self.model is None and self.tokenizer is None:
            return
        self.model = self.tokenizer = self.loaded_id = None
        gc.collect()
        import torch

        if torch.cuda.is_available():
            torch.cuda.empty_cache()

    def load(self, record, context):
        if self.loaded_id == record["id"]:
            return
        from pathlib import Path

        import torch
        from transformers import AutoModelForCausalLM, AutoTokenizer

        family, _ = check_folder(Path(record["path"]))
        self.unload()
        context.update(1, f"Loading {record['name']}")
        context.check()
        self.tokenizer = AutoTokenizer.from_pretrained(
            record["path"], local_files_only=True, trust_remote_code=False
        )
        automatic = bool(
            self.context_plan
            and self.context_key
            and self.context_key[0] == record["id"]
            and self.context_plan["status"] == "estimated"
        )
        use_cuda = torch.cuda.is_available() and (not automatic or self.context_plan["gpu_layers"] > 0)
        dtype = (
            torch.bfloat16
            if use_cuda and torch.cuda.is_bf16_supported()
            else torch.float16
            if use_cuda
            else torch.float32
        )
        self.model = AutoModelForCausalLM.from_pretrained(
            record["path"],
            local_files_only=True,
            trust_remote_code=False,
            use_safetensors=True,
            torch_dtype=dtype,
            device_map={"": "cuda:0" if use_cuda else "cpu"} if automatic else "auto",
            offload_folder=str(self.store.settings.data_dir / "text-offload"),
            **(
                {"attn_implementation": "sdpa", **attention_options(family)}
                if automatic and self.context_plan.get("attention_policy") == "efficient-sdpa"
                else attention_options(family)
            ),
        )
        self.model.eval()
        self.loaded_id = record["id"]
        context.check()

    def reply(self, record, snapshot, settings, context, on_update):
        import torch
        from transformers import StoppingCriteria, StoppingCriteriaList, TextStreamer

        try:
            load_started = time.monotonic()
            plan = self.plan(record, settings, context)
            self.load(record, context)
            load_seconds = time.monotonic() - load_started
            limit = (
                plan["context_window"]
                if plan
                else min(
                    settings["context_window"],
                    int(getattr(self.model.config, "max_position_embeddings", 8192)),
                    8192,
                )
            )
            inputs, usage = prepare_context(self.tokenizer, snapshot, limit, settings["max_tokens"])
            usage.update(context_plan=plan, context_window=limit)
            on_update("", usage)
            inputs = inputs.to(self.model.device)
            context.update(5, "Writing reply")
            started = time.monotonic()

            class Stream(TextStreamer):
                text = ""
                last_update = 0.0
                first_token_seconds = None

                def put(self, value):
                    if not self.next_tokens_are_prompt and self.first_token_seconds is None:
                        self.first_token_seconds = time.monotonic() - started
                    return super().put(value)

                def on_finalized_text(self, text, stream_end=False):
                    self.text += text
                    if stream_end or time.monotonic() - self.last_update > 0.12:
                        on_update(self.text, usage)
                        self.last_update = time.monotonic()

            class Stop(StoppingCriteria):
                def __call__(self, input_ids, scores, **kwargs):
                    return context.cancel.is_set()

            streamer = Stream(self.tokenizer, skip_prompt=True, skip_special_tokens=True)
            options = {
                **generation_memory_options(plan),
                "max_new_tokens": settings["max_tokens"],
                "do_sample": settings["temperature"] > 0,
                "streamer": streamer,
                "stopping_criteria": StoppingCriteriaList([Stop()]),
                "pad_token_id": self.tokenizer.pad_token_id or self.tokenizer.eos_token_id,
                "use_cache": True,
            }
            if settings["temperature"] > 0:
                options.update(temperature=settings["temperature"], top_p=0.9)
            with torch.inference_mode(), memory_attention(plan):
                output = self.model.generate(**inputs, **options)
            context.check()
            count = output.shape[-1] - usage["input_tokens"]
            elapsed = time.monotonic() - started
            first = streamer.first_token_seconds
            return {
                "content": streamer.text,
                **usage,
                "output_tokens": count,
                "seconds": round(elapsed, 3),
                "load_seconds": round(load_seconds, 3),
                "first_token_seconds": round(first, 3) if first is not None else None,
                "tokens_per_second": round(count / elapsed, 2) if elapsed else None,
                "decode_tokens_per_second": round((count - 1) / (elapsed - first), 2)
                if first is not None and count > 1 and elapsed > first
                else None,
                "finish_reason": "length" if count >= settings["max_tokens"] else "stop",
            }
        except Cancelled:
            raise
        except torch.OutOfMemoryError as exc:
            self.unload()
            raise UserError(
                "This text model or context is too large for the available memory. Try a smaller model or shorter context."
            ) from exc

    def converse(self, record, messages, tools, context, on_update):
        """One assistant turn. The model's own chat template describes the tools to it."""
        import torch
        from transformers import StoppingCriteria, StoppingCriteriaList

        from servus.modules.assistant.context import OUTPUT_RESERVE, fit_conversation

        options = record.get("context_options") or {}
        plan = self.plan(record, options or None, context)
        self.load(record, context)

        def render(turns):
            return self.tokenizer.apply_chat_template(
                turns,
                tools=tools or None,
                tokenize=True,
                add_generation_prompt=True,
                return_tensors="pt",
                return_dict=True,
                enable_thinking=False,
            )

        limit = (
            plan["context_window"]
            if plan
            else min(int(getattr(self.model.config, "max_position_embeddings", 8192)), 32768)
        )
        fitted, usage = fit_conversation(
            messages,
            lambda turns: render(turns)["input_ids"].shape[-1],
            limit,
            compact=options.get("auto_compact", True),
        )
        usage["context_plan"] = plan

        class Stop(StoppingCriteria):
            def __call__(self, input_ids, scores, **kwargs):
                return context.cancel.is_set()

        context.update(5, "Thinking", assistant_context=usage)
        inputs = render(fitted).to(self.model.device)
        try:
            with torch.inference_mode(), memory_attention(plan):
                output = self.model.generate(
                    **inputs,
                    **generation_memory_options(plan),
                    max_new_tokens=OUTPUT_RESERVE,
                    do_sample=False,
                    pad_token_id=self.tokenizer.pad_token_id or self.tokenizer.eos_token_id,
                    stopping_criteria=StoppingCriteriaList([Stop()]),
                )
            context.check()
            text = self.tokenizer.decode(output[0, inputs["input_ids"].shape[-1] :], skip_special_tokens=True)
        except torch.OutOfMemoryError as exc:
            self.unload()
            raise UserError(
                "The assistant ran out of GPU memory. Use a smaller model or a fresh chat."
            ) from exc
        content, calls = split_tool_calls(text)
        on_update(content, {})
        return {"content": content, **({"tool_calls": calls} if calls else {})}
