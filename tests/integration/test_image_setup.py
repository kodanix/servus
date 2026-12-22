import time

import pytest

from servus.core.config import UserError
from servus.modules.assistant.image_setup import GIB, IMAGE_STARTERS, choose_starter, starter_source
from servus.modules.assistant.schemas import ModelImport, ProjectID
from servus.modules.assistant.tools import renamed_arguments

ASSISTANT = {"source": "assistant", "chat_id": "c"}


def test_the_image_model_follows_the_graphics_card_and_the_wanted_style():
    assert choose_starter("anime", 12 * GIB)["repo"] == "cagliostrolab/animagine-xl-4.0"
    assert choose_starter("general", 8 * GIB)["family"] == "sdxl"
    # Without a strong graphics card the small model is the only one that can finish a picture.
    assert choose_starter("anime", None)["family"] == "sd"
    assert choose_starter("general", 4 * GIB)["family"] == "sd"
    for item in IMAGE_STARTERS.values():
        assert len(item["revision"]) == 40 and item["filename"].endswith(".safetensors")
        assert starter_source(item).endswith("/tree/" + item["revision"])


def test_guessed_argument_names_are_understood():
    assert renamed_arguments(ModelImport, {"model_id": "owner/repo"}) == {"source": "owner/repo"}
    assert renamed_arguments(ProjectID, {"id": "p1"}) == {"project_id": "p1"}
    # A correct call and an unrelated extra are left alone, so real mistakes are still reported.
    assert renamed_arguments(ModelImport, {"source": "a/b", "id": "x"}) == {"source": "a/b", "id": "x"}
    assert renamed_arguments(ProjectID, {"colour": "red"}) == {"colour": "red"}


def test_one_request_sets_up_a_project_that_only_needs_a_prompt(client, app, monkeypatch):
    asked = []

    def import_hub(request, context):
        asked.append(request)
        if request.kind == "lora":
            raise RuntimeError("404 from the hub")
        return app.state.store.put(
            "model",
            {"id": "base", "name": "Starter", "kind": "model", "family": "sd", "path": "unused"},
        )

    monkeypatch.setattr(app.state.app_tools.library, "import_hub", import_hub)
    chat = client.post("/api/text/chats", json={}).json()
    actor = {"source": "assistant", "chat_id": chat["id"]}

    def run(arguments, key):
        job = app.state.app_tools.invoke("setup_image_project", {**arguments, "request_id": key}, actor)
        deadline = time.monotonic() + 8
        while app.state.jobs.outcome(job["id"])["status"] in {"queued", "running"}:
            assert time.monotonic() < deadline
            time.sleep(0.05)
        return app.state.jobs.outcome(job["id"])["result"]

    # A link the model made up is never downloaded.
    result = run({"style": "anime", "lora_source": "https://huggingface.co/ModelName/x"}, "one")
    assert result["ready"] and result["project_name"] == "Anime images" and result["lora"] is None
    assert "none was named" in result["note"] and len(asked) == 1
    # A LoRA the person named is tried; when it cannot be fetched, the rest of the setup still stands.
    chat["messages"] = [
        {"role": "user", "status": "completed", "content": "use the lora someone/pretty-lora"}
    ]
    app.state.chats.persist(chat)
    named = run({"style": "anime", "lora_source": "https://huggingface.co/someone/pretty-lora"}, "two")
    assert named["ready"] and "not added" in named["note"] and asked[-1].kind == "lora"
    # Asking again reuses the project instead of creating a second one.
    assert named["project_id"] == result["project_id"] and len(app.state.store.list("project")) == 1
    assert asked[0].filename.endswith(".safetensors") and "/tree/" in asked[0].source
    project = app.state.store.get("project", result["project_id"])
    assert project["draft"]["model_id"] == "base" and project["draft"]["prompt"] == ""


def test_names_work_where_ids_are_expected_and_a_failed_call_can_be_repeated(client, app):
    chat = client.post("/api/text/chats", json={}).json()
    actor = {"source": "assistant", "chat_id": chat["id"]}
    tools = app.state.app_tools
    app.state.store.put(
        "model",
        {
            "id": "m1",
            "name": "stable-diffusion-v1-4",
            "repo": "CompVis/stable-diffusion-v1-4",
            "kind": "model",
            "family": "sd",
            "path": "unused",
        },
    )
    settings = {"model_id": "CompVis/stable-diffusion-v1-4", "prompt": "a cat"}
    call = {"project_id": "My Pictures", "settings": settings, "request_id": "same"}
    # The project does not exist yet: a plain failure, not an unknown outcome on the next try.
    for _ in range(2):
        with pytest.raises(UserError, match="could not be found"):
            tools.invoke("configure_project", dict(call), actor)
    project = tools.invoke("create_project", {"name": "My Pictures"}, actor)
    saved = tools.invoke("configure_project", dict(call), actor)
    assert saved["id"] == project["id"] and saved["draft"]["model_id"] == "m1"
