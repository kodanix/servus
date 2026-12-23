"""The agent finds and downloads Hugging Face models without the person choosing files or types."""

import time
from types import SimpleNamespace

import pytest

from servus.core.config import UserError
from servus.modules.assistant import tools as module
from servus.modules.assistant.schemas import ModelImport, ModelSearch
from servus.modules.chat.service import Chats
from servus.modules.models import gguf

GIB = 1024**3
ACTOR = {"source": "assistant", "chat_id": "c"}


def hub(monkeypatch, repositories):
    """A stand-in for Hugging Face: `repositories` maps a repository id to its downloads."""
    asked = []

    class Api:
        def list_models(self, search, **_):
            asked.append(search)
            words = search.lower().split()
            return [
                SimpleNamespace(id=name, downloads=downloads)
                for name, downloads in repositories.items()
                if all(word in name.lower() for word in words)
            ]

    monkeypatch.setattr(module, "HfApi", Api)
    return asked


def computer(app, monkeypatch, ram, vram=0):
    profile = {"ram_total": ram * GIB, "gpu": {"total_bytes": vram * GIB} if vram else None}
    monkeypatch.setattr(app.state.app_tools.insights.hardware, "profile", lambda: profile)


def test_search_uses_keywords_and_prefers_models_this_computer_can_run(app, monkeypatch):
    asked = hub(
        monkeypatch,
        {
            "big/Coder-30B-GGUF": 900,
            "maker/Coder-7B-Instruct-GGUF": 500,
            "maker/Coder-1.5B-GGUF": 300,
        },
    )
    computer(app, monkeypatch, ram=16)
    tools = app.state.app_tools
    result = tools.search(ModelSearch(query="Find a good coding model on Hugging Face"), ACTOR)
    # The sentence became keywords, the type was worked out, and the giant model is left out.
    assert all("coder" in query and "good" not in query for query in asked)
    assert [row["id"] for row in result["results"]] == [
        "maker/Coder-7B-Instruct-GGUF",
        "maker/Coder-1.5B-GGUF",
    ]
    assert result["results"][0]["size"] == "7B" and 'type "text"' in result["next"]
    # "Small" is a wish, not a word to look for.
    small = tools.search(ModelSearch(query="small coding model"), ACTOR)
    assert [row["id"] for row in small["results"]] == ["maker/Coder-1.5B-GGUF"]
    # A strong graphics card may take the big one too.
    computer(app, monkeypatch, ram=32, vram=24)
    strong = tools.search(ModelSearch(query="coding model"), ACTOR)
    assert strong["results"][0]["id"] == "big/Coder-30B-GGUF"
    assert tools.search(ModelSearch(query="zebra"), ACTOR)["results"] == []


def test_a_habitual_extra_argument_does_not_fail_the_call():
    assert module.renamed_arguments(ModelSearch, {"query": "coder", "limit": 5}) == {"query": "coder"}


def test_the_file_is_chosen_for_the_person(app, monkeypatch):
    tools = app.state.app_tools

    def variant(name, size):
        return {"filename": name, "size_bytes": size * GIB, "compatible": True}

    listing = {
        "id": "maker/Coder-7B-GGUF",
        "selection_required": True,
        "variants": [variant("c-Q2_K.gguf", 3), variant("c-Q4_K_M.gguf", 4.5), variant("c-Q8_0.gguf", 8)],
    }
    monkeypatch.setattr(tools.text_models, "inspect", lambda *_, **__: listing)
    computer(app, monkeypatch, ram=16)
    assert tools.gguf_choice("maker/Coder-7B-GGUF") == "c-Q4_K_M.gguf"
    # Nothing balanced fits: the smallest that does is taken.
    computer(app, monkeypatch, ram=7)
    assert tools.gguf_choice("maker/Coder-7B-GGUF") == "c-Q2_K.gguf"
    # Nothing fits at all: say so and how to continue, and download nothing.
    computer(app, monkeypatch, ram=4)
    with pytest.raises(UserError, match="too large for this computer"):
        tools.gguf_choice("maker/Coder-7B-GGUF")

    started = []
    monkeypatch.setattr(tools.model_imports, "start", lambda request, **kind: started.append((request, kind)))
    computer(app, monkeypatch, ram=16)
    tools.import_hub(ModelImport(source="maker/Coder-7B-GGUF"), ACTOR)
    request, kind = started[0]
    assert request.filename == "c-Q4_K_M.gguf" and kind["kind"] == "text"


def test_updating_turns_every_existing_chat_into_an_agent(client, app):
    quiet = client.post("/api/text/chats", json={"assistant_enabled": False}).json()
    assert quiet["assistant_enabled"] is False
    store = app.state.store
    store.remove_records([("agent_always_on", marker["id"]) for marker in store.list("agent_always_on")])
    Chats(store, app.state.jobs, app.state.chats.engine)
    assert client.get(f"/api/text/chats/{quiet['id']}").json()["assistant_enabled"] is True
    # It happens once: a chat that is plain for another reason later is left alone.
    client.patch(f"/api/text/chats/{quiet['id']}", json={"assistant_enabled": False})
    Chats(store, app.state.jobs, app.state.chats.engine)
    assert client.get(f"/api/text/chats/{quiet['id']}").json()["assistant_enabled"] is False


def download(app, what, monkeypatch, choice=lambda source: "file.gguf"):
    tools = app.state.app_tools
    imported = []

    def import_hub(request, context):
        imported.append(request.source)
        return {"id": "1", "name": "Model"}

    monkeypatch.setattr(tools, "gguf_choice", choice)
    monkeypatch.setattr(tools.text_models, "import_hub", import_hub)
    # The tool answers with a job, which the assistant then waits for.
    request = tools.tools["download_model"].schema(what=what)
    job = tools.tools["download_model"].handler(request, ACTOR)
    deadline = time.monotonic() + 10
    while app.state.jobs.outcome(job["id"])["status"] != "completed" and time.monotonic() < deadline:
        time.sleep(0.02)
    return imported


def test_only_a_model_that_fits_the_request_is_downloaded(app, monkeypatch):
    hub(monkeypatch, {"maker/Coder-3B-abliterated-GGUF": 50, "other/Story-abliterated-GGUF": 900})
    computer(app, monkeypatch, ram=16)
    assert download(app, "small coding model", monkeypatch) == ["maker/Coder-3B-abliterated-GGUF"]
    # Search also returns distant relatives. Those are named, never downloaded in place of the request.
    with pytest.raises(UserError, match="Nothing on Hugging Face is named like “chemistry”") as refused:
        download(app, "chemistry", monkeypatch)
    assert "The closest are: maker/Coder-3B-abliterated-GGUF" in str(refused.value)


def test_whisper_sets_up_voice_typing(app, monkeypatch):
    installed = []
    monkeypatch.setattr(app.state.dictation, "ready", lambda: False)
    monkeypatch.setattr(app.state.dictation, "install", lambda context: installed.append(True))
    assert download(app, "small whisper model", monkeypatch) == []
    assert installed == [True]


def test_parts_and_other_kinds_of_models_are_not_offered_for_chat():
    for name in (
        "mtp-Qwen-Q4_0.gguf",
        "whisper-large-v3-Q4_K_M.gguf",
        "nomic-embed-text.gguf",
        "x-draft.gguf",
    ):
        assert gguf.exclusion(name), name
    for name in ("Qwen3-1.7B-Q8_0.gguf", "clipper-7b.gguf", "Embedded-Coder-Q4.gguf"):
        assert not gguf.exclusion(name), name
