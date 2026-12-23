import time
from pathlib import Path

import pytest

from servus.core.config import UserError
from servus.modules.assistant import image_setup
from servus.modules.assistant.image_setup import GIB, IMAGE_STARTERS, starter_source, suitable_starters
from servus.modules.assistant.schemas import ModelImport, ProjectID
from servus.modules.assistant.tools import renamed_arguments

ASSISTANT = {"source": "assistant", "chat_id": "c"}


def test_the_image_model_follows_the_graphics_card():
    assert {item["family"] for item in suitable_starters(8 * GIB)} >= {"sdxl"}
    # Without a strong graphics card the small models are the only ones that can finish a picture.
    for memory in (None, 4 * GIB):
        assert {item["family"] for item in suitable_starters(memory)} == {"sd"}
    for item in (item for items in IMAGE_STARTERS.values() for item in items):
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
    chat["messages"] = [{"role": "user", "status": "completed", "content": "make a picture project"}]
    app.state.chats.persist(chat)
    actor = {"source": "assistant", "chat_id": chat["id"]}

    def run(arguments, key):
        job = app.state.app_tools.invoke("setup_image_project", {**arguments, "request_id": key}, actor)
        deadline = time.monotonic() + 8
        while app.state.jobs.outcome(job["id"])["status"] in {"queued", "running"}:
            assert time.monotonic() < deadline
            time.sleep(0.05)
        return app.state.jobs.outcome(job["id"])["result"]

    # A link the model made up is never downloaded.
    result = run({"lora_source": "https://huggingface.co/ModelName/x"}, "one")
    assert result["ready"] and result["project_name"] == "My images" and result["lora"] is None
    assert "none was named" in result["note"] and len(asked) == 1
    # A LoRA the person named is tried; when it cannot be fetched, the rest of the setup still stands.
    chat["messages"] = [
        {"role": "user", "status": "completed", "content": "use the lora someone/pretty-lora"}
    ]
    app.state.chats.persist(chat)
    named = run({"lora_source": "https://huggingface.co/someone/pretty-lora"}, "two")
    assert named["ready"] and "not added" in named["note"] and asked[-1].kind == "lora"
    # Asking again reuses the project instead of creating a second one.
    assert named["project_id"] == result["project_id"] and len(app.state.store.list("project")) == 1
    assert asked[0].filename.endswith(".safetensors") and "/tree/" in asked[0].source
    project = app.state.store.get("project", result["project_id"])
    assert project["draft"]["model_id"] == "base" and project["draft"]["prompt"] == ""


def test_a_picture_uses_what_suits_the_computer_and_tries_another_model(client, app, monkeypatch, tmp_path):
    tools = app.state.app_tools
    for name, family, added in (("New big", "sdxl", "3"), ("New small", "sd", "2"), ("Old small", "sd", "1")):
        app.state.store.put(
            "model",
            {
                "id": name.lower().replace(" ", "-"),
                "name": name,
                "kind": "model",
                "family": family,
                "path": str(tmp_path),
                "created_at": added,
            },
        )
    memory, tried, broken = [None], [], {"new-small"}
    monkeypatch.setattr(
        tools.insights.hardware, "profile", lambda: {"gpu": memory[0] and {"total_bytes": memory[0]}}
    )

    def start(project_id, request):
        tried.append(request.model_id)

        def work(context):
            if request.model_id in broken:
                raise UserError("No room for this one.")
            return {"output_ids": ["picture"]}

        return tools.jobs.submit("generate", "Making a picture", work)

    monkeypatch.setattr(tools.generation, "start", start)
    chat = client.post("/api/text/chats", json={}).json()

    def draw(key):
        tried.clear()
        actor = {"source": "assistant", "chat_id": chat["id"]}
        job = tools.invoke("create_image", {"prompt": "a red bicycle", "request_id": key}, actor)
        deadline = time.monotonic() + 8
        while app.state.jobs.outcome(job["id"])["status"] in {"queued", "running"}:
            assert time.monotonic() < deadline
            time.sleep(0.02)
        return app.state.jobs.outcome(job["id"])["result"]

    # Without a graphics card the big model waits, although it is the newest.
    result = draw("one")
    assert tried == ["new-small", "old-small"] and result["images"] == ["picture"]
    assert "New small did not work: No room for this one." in result["message"]
    memory[0] = 12 * GIB
    assert draw("two")["model"] == "New big" and tried == ["new-big"]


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


def test_make_project_understands_a_generator_a_general_project_and_small_mistakes(client, app, monkeypatch):
    asked = []
    tools = app.state.app_tools
    monkeypatch.setattr(
        tools.tools["setup_image_project"], "handler", lambda request, actor: asked.append(request) or {}
    )
    chat = client.post("/api/text/chats", json={}).json()

    def make(key, **arguments):
        actor = {"source": "assistant", "chat_id": chat["id"]}
        return tools.invoke("make_project", {**arguments, "request_id": key}, actor)

    # The name says what it is, even where the chosen kind does not.
    make("1", kind="general", name="text_to_image_generator", model="none", lora="null")
    assert (asked[-1].name, asked[-1].model, asked[-1].lora) == ("Text to image generator", "", "")
    make("2", kind="image_generator", name="Pixel", model="pixel art", lora="someone/pretty-lora")
    assert (asked[-1].model, asked[-1].lora, asked[-1].lora_source) == (
        "pixel art",
        "",
        "someone/pretty-lora",
    )
    result = make("3", kind="general", name="homework_notes")
    assert result["project"]["name"] == "Homework notes" and len(asked) == 2
    assert "cannot make videos" in make("4", kind="image_generator", name="Video generator")["message"]
    assert len(asked) == 2


def test_an_unasked_lora_is_ignored_and_a_wished_lora_is_searched(client, app, monkeypatch):
    tools, found = app.state.app_tools, []
    model = {"id": "base", "name": "Starter", "kind": "model", "family": "sd", "path": "unused"}
    monkeypatch.setattr(
        tools.library, "import_hub", lambda request, context: app.state.store.put("model", model)
    )
    monkeypatch.setattr(image_setup, "find_lora", lambda tools, wish, family: found.append((wish, family)))
    chat = client.post("/api/text/chats", json={}).json()

    def run(key, said, **arguments):
        chat["messages"] = [{"role": "user", "status": "completed", "content": said}]
        app.state.chats.persist(chat)
        actor = {"source": "assistant", "chat_id": chat["id"]}
        job = tools.invoke("setup_image_project", {**arguments, "request_id": key}, actor)
        deadline = time.monotonic() + 8
        while app.state.jobs.outcome(job["id"])["status"] in {"queued", "running"}:
            assert time.monotonic() < deadline
            time.sleep(0.05)
        return app.state.jobs.outcome(job["id"])["result"]

    plain = run("a", "Készíts egy képgenerátor projektet", lora="watercolor")
    assert plain["project"]["name"] == "My images" and plain["note"] is None and not found
    run("b", "make a picture project with a watercolor lora", name="Paint", lora="watercolor")
    assert found == [("watercolor", "sd")]
    # A look that has no model of its own comes from a LoRA, but only one the person asked for.
    monkeypatch.setattr(tools, "search", lambda request, actor: {"results": []})
    run("c", "make a pixel art generator project", name="Pixel", model="pixel art")
    assert found[-1] == ("pixel art", "sd") and len(found) == 2
    run("d", "make a picture project", name="Plain", model="oil painting")
    assert len(found) == 2
    # The model that was downloaded a moment ago is used, not searched for again.
    here = Path(app.state.store.settings.data_dir) / "mine.safetensors"
    here.write_bytes(b"weights")
    mine = {"id": "mine", "name": "mine-v2", "repo": "maker/Mine", "kind": "model", "family": "sd"}
    app.state.store.put("model", {**mine, "path": str(here)})
    assert run("e", "make a project with it", name="With it", model="maker/mine")["model"] == "mine-v2"
