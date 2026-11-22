import copy
import json
import threading
import time
from pathlib import Path

import pytest
from PIL import Image

from servus.core.config import UserError
from servus.modules.automation.graph import compile_graph
from servus.modules.automation.schemas import Workflow
from servus.modules.images.repository import ImageRepository
from servus.modules.models.labels import annotate
from servus.modules.projects.repository import ProjectRepository


def workflow(kinds, configs=None, edges=None):
    configs = configs or {}
    return Workflow(
        name="Test workflow",
        nodes=[{"id": str(i), "kind": kind, "config": configs.get(i, {})} for i, kind in enumerate(kinds)],
        edges=edges
        if edges is not None
        else [{"id": f"e{i}", "source": str(i), "target": str(i + 1)} for i in range(len(kinds) - 1)],
    )


def model(app, tmp_path, ident="base", **values):
    folder = tmp_path / ident
    folder.mkdir(exist_ok=True)
    (folder / "README.md").write_text("---\ntags: [anime]\n---\n", encoding="utf-8")
    return app.state.store.put(
        "model",
        annotate(
            {
                "id": ident,
                "name": ident,
                "family": "sdxl",
                "kind": "model",
                "format": "diffusers",
                "source": "local",
                "path": str(folder),
                **values,
            }
        ),
    )


def finish(service, run, timeout=5):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        result = service.get_run(run["id"])
        if result["status"] not in {"queued", "running"} and service.store.get("job", result["job_id"])[
            "status"
        ] not in {"queued", "running"}:
            return result
        time.sleep(0.01)
    raise AssertionError("Workflow did not finish")


def test_text_template_reply_and_markdown_are_isolated_and_persisted(app, client, tmp_path):
    project = client.post("/api/projects", json={"name": "Writing"}).json()
    folder = tmp_path / "chat-weights"
    folder.mkdir()
    app.state.store.put("text_model", {"id": "chat-model", "path": str(folder), "name": "Writer"})
    calls = []

    class Writer:
        def reply(self, model, snapshot, settings, context, on_update):
            calls.append(snapshot)
            assert settings["context_preference"] == "speed" and settings["context_target"] == 98304
            context.check()
            return {"content": "# Result\n\n" + snapshot["content"], "output_tokens": 12}

    app.state.automations.text_engine = Writer()
    flow = workflow(
        ["prompts", "template", "text", "save_text"],
        {
            0: {"prompts": ["First idea", "Second idea"]},
            1: {"template": "Write about: {input}"},
            2: {
                "model_id": "chat-model",
                "system_prompt": "Be concise.",
                "context_preference": "speed",
                "context_target": 98304,
            },
            3: {"project_id": project["id"], "filename": "draft"},
        },
    )
    preview = app.state.automations.preview(flow)
    assert preview["text_count"] == 2 and preview["file_count"] == 2
    saved = client.post("/api/automations", json=flow.model_dump()).json()
    run = finish(app.state.automations, client.post(f"/api/automations/{saved['id']}/run").json())
    assert run["status"] == "completed"
    assert [s["content"] for s in calls] == ["Write about: First idea", "Write about: Second idea"]
    assert all(s["sources"] == [] and s["turns"] == [] for s in calls)
    assert app.state.store.list("chat") == []
    assert len(run["text_results"]) == 4
    for result in run["text_results"]:
        assert Path(result["path"]).is_relative_to(Path(project["folder"]))
        assert Path(result["path"]).read_text(encoding="utf-8") == result["content"]
    assert run["text_results"][0]["usage"]["output_tokens"] == 12
    assert json.loads((Path(run["folder"]) / "run.json").read_text())["text_results"] == run["text_results"]


def test_template_export_without_inference_and_invalid_paths(app, client):
    project = client.post("/api/projects", json={"name": "Templates"}).json()
    flow = workflow(
        ["prompts", "template", "save_text"],
        {
            0: {"prompts": ["{untouched}"]},
            1: {"template": "Literal: {input}"},
            2: {"project_id": project["id"]},
        },
    )
    saved = client.post("/api/automations", json=flow.model_dump()).json()
    run = finish(app.state.automations, client.post(f"/api/automations/{saved['id']}/run").json())
    assert run["status"] == "completed" and run["text_results"][0]["content"] == "Literal: {untouched}"
    for bad in ["../outside", "folder/file", "", "C:\\outside"]:
        flow.nodes[2].config["filename"] = bad
        response = client.post("/api/automations/preview", json=flow.model_dump())
        assert response.status_code == 400
    flow.nodes[2].config["filename"] = "valid"
    flow.nodes[1].config["template"] = "Missing placeholder"
    assert client.post("/api/automations/preview", json=flow.model_dump()).status_code == 400


def test_text_failure_keeps_completed_reply(app, client, tmp_path):
    from servus.core.config import Cancelled

    folder = tmp_path / "writer"
    folder.mkdir()
    app.state.store.put("text_model", {"id": "writer", "path": str(folder)})

    class Stops:
        calls = 0

        def reply(self, *args):
            self.calls += 1
            if self.calls > 1:
                raise Cancelled()
            return {"content": "Completed first reply"}

    app.state.automations.text_engine = Stops()
    flow = workflow(["prompts", "text"], {0: {"prompts": ["First", "Second"]}, 1: {"model_id": "writer"}})
    saved = client.post("/api/automations", json=flow.model_dump()).json()
    run = finish(app.state.automations, client.post(f"/api/automations/{saved['id']}/run").json())
    assert run["status"] == "cancelled" and len(run["text_results"]) == 1
    assert Path(run["text_results"][0]["path"]).read_text() == "Completed first reply"


@pytest.mark.parametrize(
    ("kinds", "edges", "message"),
    [
        (["models", "labels"], [], "disconnected"),
        (["models", "generate"], None, "different data"),
        (["models", "models"], [], "exactly one"),
        (["models"], [], "at least one action"),
        (
            ["models", "labels", "groups"],
            [
                {"id": "a", "source": "0", "target": "1"},
                {"id": "b", "source": "1", "target": "2"},
                {"id": "c", "source": "2", "target": "1"},
            ],
            "loops",
        ),
        (
            ["models", "labels"],
            [{"id": "a", "source": "0", "target": "1"}, {"id": "b", "source": "0", "target": "1"}],
            "duplicate",
        ),
        (["models", "labels"], [{"id": "a", "source": "0", "target": "missing"}], "no longer exists"),
    ],
)
def test_invalid_graphs(kinds, edges, message):
    with pytest.raises(UserError, match=message):
        compile_graph(workflow(kinds, edges=edges))


def test_preview_is_read_only_and_execution_preserves_files_and_custom_metadata(app, client, tmp_path):
    original = model(app, tmp_path, custom_labels=["Portraits"], collections=["Keep"])
    other = model(app, tmp_path, "other", family="sd")
    before = (Path(original["path"]) / "README.md").read_bytes()
    flow = workflow(
        ["models", "filter", "labels", "tag", "groups", "collection"],
        {1: {"family": "sdxl"}, 3: {"labels": ["Favorite", "favorite"]}, 5: {"name": "Characters"}},
    )
    plan = client.post("/api/automations/preview", json=flow.model_dump()).json()
    assert plan["model_count"] == 1
    assert {g["name"] for g in plan["groups"]} >= {"Anime", "Characters", "Keep", "SDXL"}
    assert app.state.store.get("model", original["id"]) == original
    saved = client.post("/api/automations", json=flow.model_dump()).json()
    run = client.post(f"/api/automations/{saved['id']}/run").json()
    result = finish(app.state.automations, run)
    assert result["status"] == "completed"
    assert all(s["status"] == "completed" for s in result["steps"])
    assert result["model_ids"] == [original["id"]]
    updated = app.state.store.get("model", original["id"])
    assert updated["custom_labels"] == ["Portraits", "Favorite"]
    assert updated["collections"] == ["Keep", "Characters"]
    assert app.state.store.get("model", other["id"]) == other
    assert updated["path"] == original["path"]
    assert (Path(updated["path"]) / "README.md").read_bytes() == before
    assert json.loads((Path(result["folder"]) / "run.json").read_text())["status"] == "completed"
    exported = client.get(f"/api/automations/{saved['id']}/export")
    assert exported.json() == flow.model_dump()
    assert "attachment" in exported.headers["content-disposition"]


def test_organization_edit_and_refresh_and_unknown_style(client, app, tmp_path):
    m = model(app, tmp_path, "anime-in-name")
    (Path(m["path"]) / "README.md").unlink()
    app.state.store.put("model", {**m, "publisher_metadata": {}})
    route = f"/api/models/{m['id']}/organization"
    updated = client.patch(
        route, json={"labels": [" Photography ", "photography"], "collections": ["Work", "work"]}
    ).json()
    assert updated["custom_labels"] == ["Photography"]
    assert updated["collections"] == ["Work"]
    assert "style:photography" in [g["id"] for g in updated["auto_groups"]]
    refreshed = client.post(f"/api/models/{m['id']}/labels").json()
    assert refreshed["custom_labels"] == ["Photography"]
    removed = client.patch(route, json={"labels": [], "collections": []}).json()
    assert "style:unclassified" in [g["id"] for g in removed["auto_groups"]]
    assert not any(g["dimension"] == "custom" for g in removed["auto_groups"])


def test_invalid_config_and_full_labels_fail_before_mutation(app, tmp_path):
    m = model(app, tmp_path, custom_labels=[f"label{i}" for i in range(24)])
    service = app.state.automations
    with pytest.raises(UserError, match="Extra inputs"):
        service.preview(workflow(["models", "labels"], {1: {"shell": "not allowed"}}))
    with pytest.raises(UserError, match="24 custom"):
        service.preview(workflow(["models", "tag"], {1: {"labels": ["extra"]}}))
    assert app.state.store.get("model", m["id"]) == m


def test_save_rejects_malformed_import_but_allows_disconnected_draft(client):
    draft = workflow(["models", "groups"], edges=[]).model_dump()
    assert client.post("/api/automations", json=draft).status_code == 201
    draft["nodes"][1]["config"] = {"dimensions": "not-a-list"}
    assert client.post("/api/automations", json=draft).status_code == 400
    draft["nodes"][1]["config"] = {}
    draft["edges"] = [{"id": "a", "source": "0", "target": "missing"}]
    assert client.post("/api/automations", json=draft).status_code == 400
    assert len(client.get("/api/automations").json()) == 1


def test_branch_merge_uses_unique_models_and_preserves_each_action(app, tmp_path):
    model(app, tmp_path)
    flow = workflow(
        ["models", "tag", "collection", "groups"],
        {1: {"labels": ["new"]}, 2: {"name": "Keep"}},
        edges=[
            {"id": "a", "source": "0", "target": "1"},
            {"id": "b", "source": "0", "target": "2"},
            {"id": "c", "source": "1", "target": "3"},
            {"id": "d", "source": "2", "target": "3"},
        ],
    )
    service = app.state.automations
    saved = service.save(flow)
    result = finish(service, service.start(saved["id"]))
    assert result["status"] == "completed"
    assert result["steps"][-1]["count"] == 1
    updated = app.state.store.get("model", "base")
    assert updated["custom_labels"] == ["new"] and updated["collections"] == ["Keep"]
    app.state.jobs.close()


class FakeEngine:
    def __init__(self, store, after_image=None):
        self.store, self.after_image, self.requests = store, after_image, []

    def generate(self, project_id, request, context):
        self.requests.append(request)
        ids = []
        for i in range(request.count):
            context.check()
            result = ImageRepository(self.store).save(
                project_id,
                Image.new("RGB", (16, 16), "orange"),
                {"prompt": request.prompt, "seed": request.seed, **context.provenance},
            )
            ids.append(result["id"])
            context.update(100 * (i + 1) / request.count, "Generated", output_ids=ids)
            if self.after_image:
                self.after_image(context)
            context.check()
        return {"output_ids": ids}


def generation(app, tmp_path, prompts=None, count=1):
    m = model(app, tmp_path)
    p = ProjectRepository(app.state.store).create("Generated")
    flow = workflow(
        ["prompts", "generate", "favorites"],
        {
            0: {"prompts": prompts or ["First idea", "Second idea"]},
            1: {"project_id": p["id"], "model_id": m["id"], "seed": 42, "count": count},
        },
    )
    return flow, p


def test_generation_favorites_provenance_and_duplicate_prompts(app, client, tmp_path):
    service = app.state.automations
    service.engine = FakeEngine(app.state.store)
    flow, project = generation(app, tmp_path, ["Same prompt", "Same prompt"], count=2)
    assert service.preview(flow)["image_count"] == 4
    saved = service.save(flow)
    result = finish(service, service.start(saved["id"]))
    assert result["status"] == "completed"
    assert len(result["output_ids"]) == 4
    assert [r.seed for r in service.engine.requests] == [42, 44]
    assert Path(result["folder"]).is_relative_to(project["folder"])
    outputs = ImageRepository(app.state.store).list(project["id"])
    assert all(o["favorite"] for o in outputs)
    assert all(o["automation_run_id"] == result["id"] for o in outputs)
    assert all(o["workflow_node_id"] == "1" for o in outputs)


def test_cancel_preserves_finished_images_and_skips_downstream_steps(app, client, tmp_path):
    service = app.state.automations
    service.engine = FakeEngine(app.state.store, after_image=lambda context: context.context.cancel.set())
    flow, project = generation(app, tmp_path, count=2)
    saved = service.save(flow)
    result = finish(service, service.start(saved["id"]))
    assert result["status"] == "cancelled"
    assert len(result["output_ids"]) == 1
    assert result["steps"][-1]["status"] == "skipped"
    assert not ImageRepository(app.state.store).list(project["id"])[0]["favorite"]


def test_queued_run_captures_definition_and_model_scope(app, client, tmp_path):
    service = app.state.automations
    model(app, tmp_path)
    release = threading.Event()
    app.state.jobs.submit("test", "Hold worker", lambda context: release.wait(3))
    saved = service.save(workflow(["models", "tag"], {1: {"labels": ["Original"]}}))
    try:
        queued = service.start(saved["id"])
        service.save(workflow(["models", "tag"], {1: {"labels": ["Edited later"]}}), saved["id"])
        model(app, tmp_path, "added-later")
    finally:
        release.set()
    result = finish(service, queued)
    assert result["status"] == "completed"
    assert app.state.store.get("model", "base")["custom_labels"] == ["Original"]
    assert not app.state.store.get("model", "added-later").get("custom_labels")


def test_limits_archive_and_missing_generation_settings(app, client, tmp_path):
    service = app.state.automations
    flow, project = generation(app, tmp_path, [f"Idea {i}" for i in range(20)], count=4)
    with pytest.raises(UserError, match="40 generated"):
        service.preview(flow)
    with pytest.raises(UserError, match="choose a project"):
        service.preview(workflow(["prompts", "generate"], {0: {"prompts": ["Idea"]}}))
    simple = service.save(workflow(["models", "labels"]))
    client.post(f"/api/automations/{simple['id']}/archive")
    assert not client.get("/api/automations").json()
    assert client.post(f"/api/automations/{simple['id']}/run").status_code == 400
    flow.nodes[1].config["count"] = 1
    ProjectRepository(app.state.store).update(project["id"], archived=True)
    with pytest.raises(UserError, match="Restore"):
        service.preview(flow)


def test_restarted_job_reconciles_run_state(app, client, tmp_path):
    service = app.state.automations
    model(app, tmp_path)
    saved = service.save(workflow(["models", "labels"]))
    result = finish(service, service.start(saved["id"]))
    stale = copy.deepcopy(result)
    stale["status"] = "running"
    stale["steps"][-1]["status"] = "running"
    app.state.store.put("automation_run", stale)
    job = app.state.store.get("job", result["job_id"])
    app.state.store.put("job", {**job, "status": "failed", "message": "Interrupted when the app closed."})
    recovered = service.get_run(result["id"])
    assert recovered["status"] == "failed"
    assert recovered["steps"][-1]["status"] == "failed"


def test_queued_generation_blocks_archiving_and_can_be_cancelled(client, app, tmp_path):
    service = app.state.automations
    flow, project = generation(app, tmp_path)
    release = threading.Event()
    app.state.jobs.submit("test", "Hold worker", lambda context: release.wait(3))
    saved = service.save(flow)
    try:
        queued = service.start(saved["id"])
        assert client.patch(f"/api/projects/{project['id']}", json={"archived": True}).status_code == 400
        assert client.post(f"/api/automations/runs/{queued['id']}/cancel").status_code == 200
    finally:
        release.set()
    result = finish(service, queued)
    assert result["status"] == "cancelled"
    # The coordinator may prepare metadata while the compute worker is occupied.
    # Cancellation must prevent queued inference and preserve completed metadata.
    assert result["output_ids"] == []
    assert all(step["status"] in {"skipped", "cancelled", "completed"} for step in result["steps"])
    assert not ImageRepository(app.state.store).list(project["id"])
