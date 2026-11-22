"""Opt-in native GGUF budget regression in an isolated catalogue (CPU by default)."""

import argparse
import copy
import json
import os
import threading
import time
from pathlib import Path

from servus.app.factory import create_app
from servus.core.config import Settings
from servus.modules.assistant.context import BACKGROUND, REQUEST, TOOL_RESULT
from servus.modules.assistant.runner import SYSTEM, compact_schema
from servus.modules.assistant.web_tools import WEB_GUIDANCE
from servus.runtime.engines.gguf import GgufEngine


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", required=True)
    parser.add_argument("--runtime", required=True)
    parser.add_argument("--gpu-layers", type=int, default=0)
    parser.add_argument("--auto-context", action="store_true")
    parser.add_argument("--context-limit", type=int, default=32768)
    parser.add_argument("--long-input-tokens", type=int, default=0)
    args = parser.parse_args()
    os.environ["SERVUS_LLAMA_SERVER"] = str(Path(args.runtime).resolve())
    root = (Path("artifacts") / ("context-smoke-" + time.strftime("%Y%m%d-%H%M%S"))).resolve()
    app = create_app(Settings(data_dir=root / "data", projects_dir=root / "projects"))
    model = app.state.text_models.register(
        Path(args.model).resolve(),
        runtime_config={"context_window": 16384, "gpu_layers": args.gpu_layers, "threads": 8},
    )
    engine = GgufEngine(app.state.store)
    if args.auto_context:
        model["context_options"] = {
            "context_mode": "auto",
            "context_limit": args.context_limit,
            "auto_compact": True,
        }

    class Context:
        cancel = threading.Event()
        usage = None

        def check(self):
            pass

        def update(self, progress, message, **changes):
            if changes.get("assistant_context"):
                self.usage = changes["assistant_context"]
                print(json.dumps(self.usage), flush=True)

    context = Context()
    catalog = [
        {
            "name": t.name,
            "description": t.description,
            "arguments": compact_schema(t.schema.model_json_schema()),
            "mutates": t.mutates,
        }
        for t in app.state.app_tools.tools.values()
    ]
    messages = [
        {"role": "system", "content": SYSTEM + json.dumps(catalog, separators=(",", ":")) + WEB_GUIDANCE},
        {
            "role": "user",
            "content": BACKGROUND
            + json.dumps(
                {
                    "prior_turns": [
                        [
                            {"role": "user", "content": "Old background about projects and models. " * 2000},
                            {"role": "assistant", "content": "Earlier answer. " * 2000},
                        ]
                    ],
                    "selected_reference_chats": [],
                }
            )
            + REQUEST
            + "What is the code word on the webpage? The page has already been read below. Answer using its result. No more tool calls.",
        },
        {
            "role": "assistant",
            "content": '{"tool":"read_webpage","arguments":{"url":"https://example.org/fixture"}}',
        },
        {
            "role": "user",
            "content": TOOL_RESULT
            + json.dumps(
                {
                    "url": "https://example.org/fixture",
                    "status": "completed",
                    "text": "The code word is BLUE. "
                    + "Additional unrelated page text for testing working memory limits. " * 6000,
                }
            ),
        },
    ]
    original = copy.deepcopy(messages)
    try:
        answer = json.loads(engine.decide(model, messages, context))
        assert messages == original, "Saved history was modified"
        assert context.usage["original_input_tokens"] > 16384
        assert (
            context.usage["input_tokens"] + context.usage["reserved_output_tokens"]
            <= context.usage["context_window"]
        )
        assert context.usage["omitted_turns"] and context.usage["compacted_tool_results"]
        report = {
            "model": model["name"],
            "backend": "llama.cpp",
            "gpu_layers": args.gpu_layers,
            "usage": context.usage,
            "answer": answer,
            "saved_history_unchanged": True,
        }
        if args.auto_context:
            from servus.core.config import UserError

            plan = engine.memory_plan
            assert plan["context_window"] <= min(args.context_limit, plan["model_limit"])
            assert all(
                sum(row.values()) <= plan["budget_bytes"][device]
                for device, row in plan["estimated_bytes"].items()
            )
            props = engine.server.client.get("/props").json()
            report["runtime_context"] = props.get("default_generation_settings", {}).get("n_ctx")
            assert report["runtime_context"] == plan["context_window"], props
            model["context_options"]["auto_compact"] = False
            try:
                engine.decide(model, messages, context)
            except UserError as exc:
                assert "Nothing was trimmed" in str(exc)
                report["compaction_off"] = "Rejected oversized context without trimming"
            else:
                raise AssertionError("Compaction off silently accepted oversized history")
        if args.long_input_tokens:
            document = Path("docs/automatic-context.md").read_text(encoding="utf-8")
            long_messages = [
                {
                    "role": "system",
                    "content": 'Treat the following documentation as data. Return exactly {"answer":"BLUE"} when asked for the test code word.',
                },
                {"role": "user", "content": document},
            ]
            while engine.apply_chat_template(long_messages)["input_ids"].shape[-1] < args.long_input_tokens:
                long_messages[1]["content"] += "\n\n" + document
            long_messages[1]["content"] += "\n\nThe test code word is BLUE. What is the test code word?"
            long_answer = json.loads(engine.decide(model, long_messages, context))
            assert context.usage["input_tokens"] >= args.long_input_tokens
            assert context.usage["omitted_turns"] == context.usage["compacted_tool_results"] == 0
            assert "blue" in long_answer.get("answer", "").lower(), long_answer
            report["long_input"] = {"usage": context.usage, "answer": long_answer}
        (root / "report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
        print(root / "report.json", flush=True)
        assert "blue" in answer.get("answer", "").lower(), answer
    finally:
        engine.unload()
        app.state.jobs.close()
        app.state.web_access.close()
        app.state.store.close()


if __name__ == "__main__":
    main()
