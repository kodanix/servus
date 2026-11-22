"""Opt-in real-model web smoke check in an isolated catalogue (no live chat mutations)."""

import argparse
import json
import time
from pathlib import Path

import httpx
from fastapi.testclient import TestClient

from servus.app.factory import create_app
from servus.core.config import Settings


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model-id", required=True, help="Already installed text model ID")
    parser.add_argument("--port", type=int, default=7865, help="Live Servus port, read-only model lookup")
    args = parser.parse_args()
    with httpx.Client(base_url=f"http://127.0.0.1:{args.port}/api", timeout=20) as live:
        runtime = live.get("/runtime").json()
        if runtime.get("busy") or runtime.get("alive"):
            raise SystemExit("Unload the idle live model before this opt-in test to avoid GPU contention.")
        model = next(item for item in live.get("/text/models").json() if item["id"] == args.model_id)
    output = (
        Path(__file__).resolve().parents[1] / "artifacts" / ("web-smoke-" + time.strftime("%Y%m%d-%H%M%S"))
    )
    output.mkdir(parents=True)
    report = {"model": model["name"], "model_id": model["id"], "turns": []}
    app = create_app(Settings(data_dir=output / "data", projects_dir=output / "projects"))
    app.state.store.put("text_model", model)
    with TestClient(app, headers={"X-Servus-Client": "1"}) as client:

        def post(path, values):
            result = client.post("/api" + path, json=values)
            result.raise_for_status()
            return result.json()

        project = post("/projects", {"name": "Web smoke downloads"})
        requests = [
            "Search the web for abliterated models using web_search with query abliterated models and limit 5. Read one result with web_read, then briefly explain what you found with a source link. Do not download or import anything.",
            "Search the web for the official Python programming language website. Read the official homepage, then give me its title and a link. Stop after answering.",
            "Read https://example.com and download that page as reference.html into the selected project. Tell me the page title and whether the file is saved. Do only these actions.",
            "Open https://example.com in the browser. Follow the Learn more link using the observed page controls. Tell me the destination title and URL, then close the browser. Do not submit any forms.",
        ]
        for prompt in requests:
            chat = post(
                "/text/chats",
                {
                    "title": "Web smoke",
                    "model_id": model["id"],
                    "assistant_enabled": True,
                    "web_project_id": project["id"],
                },
            )
            post(f"/text/chats/{chat['id']}/messages", {"content": prompt})
            start = time.monotonic()
            last = None
            while time.monotonic() - start < 360:
                current = client.get(f"/api/text/chats/{chat['id']}").json()
                reply = current["messages"][-1]
                state = [(a["tool"], a["status"]) for a in reply.get("actions", [])]
                if state != last:
                    print(
                        json.dumps({"actions": state, "seconds": round(time.monotonic() - start, 1)}),
                        flush=True,
                    )
                    last = state
                if reply["status"] not in {"running", "queued"}:
                    break
                time.sleep(0.5)
            else:
                post(f"/text/chats/{chat['id']}/stop", {})
                raise AssertionError("Real model exceeded six-minute test limit")
            report["turns"].append({"prompt": prompt, "seconds": time.monotonic() - start, "reply": reply})
            (output / "report.json").write_text(
                json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8"
            )
            print(
                json.dumps(
                    {"status": reply["status"], "answer": reply["content"], "error": reply.get("error")}
                ),
                flush=True,
            )
            assert reply["status"] == "completed", reply.get("error")
        expected = [
            {"web_search", "web_read"},
            {"web_search", "web_read"},
            {"web_read", "download_file"},
            {"browser_open", "browser_action", "browser_close"},
        ]
        for turn, names in zip(report["turns"], expected, strict=True):
            assert names <= {
                a["tool"] for a in turn["reply"].get("actions", []) if a["status"] == "completed"
            }
        report["verified"] = True
        (output / "report.json").write_text(
            json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8"
        )
        print(str(output / "report.json"), flush=True)


if __name__ == "__main__":
    main()
