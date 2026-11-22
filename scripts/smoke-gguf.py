"""Opt-in GGUF integration smoke check in a disposable catalogue; no live chat edits."""

import argparse
import json
import os
import time
from pathlib import Path

import httpx
import psutil
from fastapi.testclient import TestClient

from servus.app.factory import create_app
from servus.core.config import Settings


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", required=True)
    parser.add_argument("--runtime", required=True)
    args = parser.parse_args()
    with httpx.Client(base_url="http://127.0.0.1:7865/api") as live:
        state = live.get("/runtime").json()
        if state.get("busy") or state.get("alive"):
            raise SystemExit("Unload the idle live worker first to avoid GPU contention.")
    os.environ["SERVUS_LLAMA_SERVER"] = str(Path(args.runtime).resolve())
    root = Path("artifacts") / ("gguf-smoke-" + time.strftime("%Y%m%d-%H%M%S"))
    root = root.resolve()
    app = create_app(Settings(data_dir=root / "data", projects_dir=root / "projects"))
    model = app.state.text_models.register(
        Path(args.model).resolve(), runtime_config={"context_window": 16384, "gpu_layers": -1, "threads": 0}
    )
    report = {"model": model, "checks": []}
    with TestClient(app, headers={"X-Servus-Client": "1"}) as client:

        def post(path, data):
            result = client.post("/api" + path, json=data)
            result.raise_for_status()
            return result.json()

        def finish(chat_id):
            started = time.monotonic()
            while time.monotonic() - started < 180:
                current = client.get(f"/api/text/chats/{chat_id}").json()["messages"][-1]
                if current["status"] not in {"queued", "running"}:
                    report["checks"].append(current)
                    (root / "report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
                    print(json.dumps(current), flush=True)
                    return current
                time.sleep(0.2)
            raise AssertionError("GGUF reply exceeded smoke-test deadline")

        chat = post("/text/chats", {"model_id": model["id"]})
        post(f"/text/chats/{chat['id']}/messages", {"content": "What is 2 + 2? Answer with the number only."})
        answer = finish(chat["id"])
        assert answer["status"] == "completed" and "4" in answer["content"]
        runtime = client.get("/api/runtime").json()
        children = psutil.Process(runtime["pid"]).children(recursive=True)
        assert children, "Expected a separately managed llama-server"
        report["runtime"] = runtime
        post("/runtime/unload", {})
        time.sleep(0.5)
        assert all(not p.is_running() for p in children), "Unload left a llama-server running"
        post(
            f"/text/chats/{chat['id']}/messages", {"content": "Write a very long story about a small robot."}
        )
        time.sleep(2)
        post(f"/text/chats/{chat['id']}/stop", {})
        cancelled = finish(chat["id"])
        assert cancelled["status"] in {"cancelled", "stopped"}, cancelled
        post("/runtime/unload", {})
        post(f"/text/chats/{chat['id']}/messages", {"content": "What is 3 + 3? Answer with the number only."})
        answer = finish(chat["id"])
        assert answer["status"] == "completed" and "6" in answer["content"]
        agent = post("/text/chats", {"model_id": model["id"], "assistant_enabled": True})
        post(
            f"/text/chats/{agent['id']}/messages",
            {
                "content": "Call list_models with type text exactly once. Then tell me the name of the installed model. Do not call any other tools."
            },
        )
        answer = finish(agent["id"])
        assert answer["status"] == "completed", answer
        assert any(
            a["tool"] == "list_models" and a["status"] == "completed" for a in answer.get("actions", [])
        ), answer
        report["verified"] = True
        (root / "report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(root / "report.json", flush=True)


if __name__ == "__main__":
    main()
