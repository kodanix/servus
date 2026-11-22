"""Opt-in real-model selection check in an isolated catalogue; CPU only."""

import argparse
import json
import os
import time
from pathlib import Path

import psutil
from fastapi.testclient import TestClient

from servus.app.factory import create_app
from servus.core.config import Settings


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--first-model", required=True)
    parser.add_argument("--second-model", required=True)
    parser.add_argument("--runtime", required=True)
    args = parser.parse_args()
    os.environ["SERVUS_LLAMA_SERVER"] = str(Path(args.runtime).resolve())
    root = (Path("artifacts") / ("chat-residency-smoke-" + time.strftime("%Y%m%d-%H%M%S"))).resolve()
    app = create_app(Settings(data_dir=root / "data", projects_dir=root / "projects"))
    with TestClient(app, headers={"X-Servus-Client": "1"}) as client:
        models = [
            app.state.text_models.register(
                Path(filename).resolve(),
                runtime_config={
                    "context_window": 4096,
                    "gpu_layers": 0,
                    "threads": 4,
                },
            )
            for filename in (args.first_model, args.second_model)
        ]
        chats = []
        for title, model in (("First", models[0]), ("Shared model", models[0]), ("Other model", models[1])):
            response = client.post(
                "/api/text/chats", json={"title": title, "model_id": model["id"], "context_mode": "manual"}
            )
            assert response.status_code == 201, response.text
            chats.append(response.json())

        def select(chat):
            response = client.post(f"/api/text/chats/{chat['id']}/activate", json={})
            assert response.status_code == 202, response.text
            deadline = time.monotonic() + 120
            while time.monotonic() < deadline:
                state = client.get("/api/runtime").json()
                focus = state.get("chat_focus") or {}
                if focus.get("phase") == "error":
                    raise AssertionError(focus["error"])
                if focus.get("phase") == "ready":
                    assert state["loaded_id"] == chat["model_id"]
                    children = [
                        p for p in psutil.Process(state["pid"]).children() if "llama-server" in p.name()
                    ]
                    assert len(children) == 1
                    return state["pid"], children[0].pid
                time.sleep(0.1)
            raise AssertionError("Model preparation timed out")

        first = select(chats[0])
        shared = select(chats[1])
        assert shared == first, "Same model must reuse both worker and llama-server"
        different = select(chats[2])
        assert different[0] == first[0] and different[1] != first[1]
        assert not psutil.pid_exists(first[1]), "Previous model process must be gone"
        assert client.post("/api/runtime/unload", json={}).status_code == 200
        for _ in range(3):
            client.get(f"/api/text/chats/{chats[2]['id']}")
            state = client.get("/api/runtime").json()
            assert not state["alive"] and state["chat_focus"] is None
        restored = select(chats[0])
        assert restored[0] != first[0]
        report = {
            "same_model_reused": True,
            "different_model_replaced": True,
            "one_llama_server": True,
            "manual_unload_preserved": True,
            "explicit_reselection_reloads": True,
            "transcripts_unchanged": all(
                not client.get(f"/api/text/chats/{c['id']}").json()["messages"] for c in chats
            ),
        }
        (root / "report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
        print(json.dumps({"root": str(root), **report}), flush=True)


if __name__ == "__main__":
    main()
