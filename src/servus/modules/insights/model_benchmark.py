"""Opt-in short, reproducible text benchmark; no chat history or tools are involved."""

import hashlib
import json
from pathlib import Path
from statistics import median
from typing import Literal

from pydantic import Field

from servus.core.config import UserError
from servus.core.identity import now, uid
from servus.core.model_execution import MAX_MODEL_CONTEXT
from servus.infrastructure.persistence.resource_settings import ResourceSettings
from servus.modules.chat.memory import model_limits, plan_context
from servus.modules.chat.schemas import Strict

PROMPT = "Explain in plain language how a rainbow forms. Use several complete sentences."


def workload_prompt(workload, context_window, max_tokens):
    if workload == "short":
        return PROMPT
    if workload == "tools":
        tools = [
            {
                "name": name,
                "arguments": {"query": "string", "project_id": "string"},
                "description": "Read scoped project information. Never change or remove files.",
            }
            for name in (
                "search_documents",
                "read_document",
                "list_projects",
                "list_models",
                "read_repository",
                "read_task",
                "list_files",
                "read_settings",
            )
        ]
        return (
            "Available tools: "
            + json.dumps(tools)
            + "\nWhich read-only tool would answer a question about a project document? Return a JSON action. Do not execute anything."
        )
    budget = min(48000, max(800, (context_window - max_tokens - 384) * 2))
    paragraph = "The service team checks equipment each Monday. Requests arrive by email and are copied to the weekly report. The next review must identify outstanding work, owners and deadlines. "
    notes = "\n".join(f"Note {i + 1}: {paragraph}" for i in range(max(1, budget // (len(paragraph) + 12))))
    return "Summarize these work notes into three actionable recommendations:\n" + notes


class Benchmark(Strict):
    model_id: str
    context_window: int = Field(default=2048, ge=1024, le=MAX_MODEL_CONTEXT)
    max_tokens: int = Field(default=128, ge=32, le=256)
    cold_start: bool = True
    workload: Literal["short", "documents", "tools"] = "short"


class CompareConfigurations(Strict):
    model_id: str
    max_tokens: int = Field(default=96, ge=32, le=256)
    repeats: int = Field(default=2, ge=2, le=3)
    workload: Literal["short", "documents", "tools"] = "short"


def model_identity(model):
    path = Path(model.get("path", ""))
    stamp = (path.stat().st_size, path.stat().st_mtime_ns) if path.is_file() else None
    if path.is_dir():
        stamp = [
            (str(file.relative_to(path)), file.stat().st_size, file.stat().st_mtime_ns)
            for file in sorted(path.rglob("*"))
            if file.is_file() and file.suffix in {".safetensors", ".bin", ".gguf", ".json", ".model"}
        ]
    return hashlib.sha256(
        json.dumps([model["id"], model.get("revision"), model.get("backend"), str(path), stamp]).encode()
    ).hexdigest()


def comparison_plans(model, data_dir, context, *, policy=None):
    ceiling = min(model_limits(model)[0], MAX_MODEL_CONTEXT)

    def probe(target, preference="balanced"):
        context.check()
        context.update(0, "Checking a context candidate")
        target = min(ceiling, target)
        return plan_context(
            model,
            {
                "context_mode": "auto",
                "context_target": target,
                "context_limit": target,
                "context_preference": preference,
                "memory_reserve_mb": 1536,
            },
            data_dir,
            policy=policy,
        )

    speed = probe(4096, "speed")
    balanced = probe(16384)
    longest = max((speed, balanced), key=lambda plan: plan["context_window"])
    probes = [speed["context_window"], balanced["context_window"]]
    while longest["context_window"] < ceiling:
        target = min(ceiling, max(16384, longest["context_window"] * 2))
        try:
            candidate = probe(target)
        except UserError:
            # A larger allocation failing does not invalidate a verified smaller one.
            break
        probes.append(target)
        # An unattainable target can fall back to the allocator's faster placement.
        # Never replace an already verified larger context with that fallback.
        if candidate["context_window"] > longest["context_window"]:
            longest = candidate
        if candidate["context_window"] < target:
            break
    longest = {
        **longest,
        "comparison_probes": probes,
        "comparison_note": "Largest verified context on a bounded doubling ladder; not a proof of the absolute maximum across all placements.",
    }
    return [("speed", speed), ("balanced", balanced), ("long-context", longest)]


class Benchmarks:
    def __init__(self, store, jobs, runtime, engine, hardware):
        self.store, self.jobs, self.runtime, self.engine, self.hardware = (
            store,
            jobs,
            runtime,
            engine,
            hardware,
        )
        jobs.retry_handlers["benchmark"] = lambda payload, token: self.start(
            Benchmark.model_validate(payload)
        )
        jobs.retry_handlers["benchmark-compare"] = lambda payload, token=None: self.compare(
            CompareConfigurations.model_validate(payload)
        )

    def start(self, request):
        model = self.store.get("text_model", request.model_id)
        config = request.model_dump()
        prompt = workload_prompt(request.workload, request.context_window, request.max_tokens)

        def work(context):
            if request.cold_start:
                self.runtime.unload()
            before = self.runtime.status()
            settings = {
                "context_mode": "manual",
                "temperature": 0,
                "context_window": request.context_window,
                "max_tokens": request.max_tokens,
            }
            result = self.engine.reply(
                model,
                {
                    "content": prompt,
                    "system_prompt": "You are a helpful assistant.",
                    "turns": [],
                    "sources": [],
                },
                settings,
                context,
                lambda *_: None,
            )
            record = {
                "id": uid(),
                "created_at": now(),
                "model_id": model["id"],
                "model_name": model["name"],
                "revision": model.get("revision"),
                "configuration": config,
                "settings": settings,
                "warm_start": before.get("loaded_id") == model["id"],
                "prompt": prompt,
                "workload": request.workload,
                "hardware": self.hardware.profile(),
                **result,
            }
            self.store.persist(
                "benchmark", record, self.store.settings.data_dir / "benchmarks" / f"{record['id']}.json"
            )
            return {"benchmark_id": record["id"]}

        return self.jobs.submit("benchmark", "Measuring " + model["name"], work, payload=config)

    def compare(self, request):
        model = self.store.get("text_model", request.model_id)
        identity = model_identity(model)

        def work(context):
            self.runtime.unload()
            candidates = []
            policy = ResourceSettings(self.store).policy()
            for name, plan in comparison_plans(model, self.store.settings.data_dir, context, policy=policy):
                settings = {
                    "context_mode": "manual",
                    "context_window": plan["context_window"],
                    "temperature": 0,
                    "max_tokens": request.max_tokens,
                }
                runtime_config = {**model.get("runtime_config", {}), "context_window": plan["context_window"]}
                if model.get("backend") == "llama.cpp":
                    runtime_config["gpu_layers"] = plan.get("gpu_layers", -1)
                candidates.append((name, settings, runtime_config, plan))
            ids = []
            for name, settings, runtime_config, plan in candidates:
                context.check()
                self.runtime.unload()
                candidate = {**model, "runtime_config": runtime_config}
                samples, failure = [], None
                prompt = workload_prompt(request.workload, settings["context_window"], request.max_tokens)
                try:
                    for repetition in range(request.repeats):
                        if ResourceSettings(self.store).policy() != policy:
                            raise UserError("System usage changed. Run the benchmark again.")
                        context.update(
                            100 * (len(ids) + repetition / request.repeats) / len(candidates),
                            "Measuring " + name,
                        )
                        sample = self.engine.reply(
                            candidate,
                            {
                                "content": prompt,
                                "system_prompt": "You are a helpful assistant.",
                                "turns": [],
                                "sources": [],
                            },
                            settings,
                            context,
                            lambda *_: None,
                        )
                        context.check()
                        if ResourceSettings(self.store).policy() != policy:
                            raise UserError("System usage changed. Run the benchmark again.")
                        samples.append({key: value for key, value in sample.items() if key != "content"})
                except UserError as exc:
                    failure = str(exc)
                finally:
                    self.runtime.unload()
                record = {
                    "id": uid(),
                    "created_at": now(),
                    "model_id": model["id"],
                    "model_name": model["name"],
                    "revision": model.get("revision"),
                    "model_identity": identity,
                    "resource_level": policy.level,
                    "profile": name,
                    "configuration": {
                        "model_id": model["id"],
                        "context_window": settings["context_window"],
                        "max_tokens": request.max_tokens,
                        "repeats": request.repeats,
                        "workload": request.workload,
                    },
                    "settings": settings,
                    "runtime_config": runtime_config,
                    "context_plan": plan,
                    "hardware": self.hardware.profile(),
                    "samples": samples,
                    "error": failure,
                    "measured": not failure and len(samples) == request.repeats,
                    "prompt": prompt,
                    "workload": request.workload,
                    "warm_start": False,
                    "load_seconds": samples[0].get("load_seconds", 0) if samples else 0,
                    "output_tokens": samples[-1].get("output_tokens", 0) if samples else 0,
                    "method": "One cold run followed by identical warm prompts. Medians use warm runs; inspect input tokens and cached tokens. Document prompts scale with allocated context up to 48,000 characters. Tool prompts simulate selection only. This does not measure every task or a full context window.",
                }
                for key in (
                    "first_token_seconds",
                    "tokens_per_second",
                    "decode_tokens_per_second",
                    "input_tokens",
                    "prompt_cached_tokens",
                    "prompt_processed_tokens",
                ):
                    values = [s[key] for s in samples[1:] if s.get(key) is not None]
                    record[key] = round(median(values), 3) if values else None
                for key in ("worker_peak_rss_bytes", "gpu_peak_bytes"):
                    values = [s[key] for s in samples if s.get(key) is not None]
                    record[key] = max(values) if values else None
                self.store.persist(
                    "benchmark", record, self.store.settings.data_dir / "benchmarks" / f"{record['id']}.json"
                )
                ids.append(record["id"])
            return {"benchmark_ids": ids}

        return self.jobs.submit(
            "benchmark-compare",
            "Comparing configurations for " + model["name"],
            work,
            payload=request.model_dump(),
        )

    def apply(self, benchmark_id, chat_id, chats, models):
        with self.jobs.lock:
            result = self.store.get("benchmark", benchmark_id)
            chat = chats.get(chat_id)
            model = self.store.get("text_model", chat["model_id"])
            if (
                not result.get("measured")
                or result["model_id"] != model["id"]
                or result.get("model_identity") != model_identity(model)
                or result.get("resource_level") != ResourceSettings(self.store).policy().level
            ):
                raise UserError("Measure this model configuration again before applying it.")
            if any(m["status"] in {"queued", "running"} for m in chat["messages"]):
                raise UserError("Wait for the current reply before changing its measured profile.")
            from servus.modules.chat.schemas import ChatUpdate, GgufSettings

            with self.store.transaction(flush=True):
                if model.get("backend") == "llama.cpp":
                    models.configure(model["id"], GgufSettings.model_validate(result["runtime_config"]))
                return chats.update(
                    chat_id,
                    ChatUpdate(context_mode="manual", context_window=result["settings"]["context_window"]),
                )
