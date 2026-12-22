import copy
import json
import threading
import time
from pathlib import Path
from types import SimpleNamespace

import pytest

from servus.core.config import UserError
from servus.modules.chat.context import completed_turns, prepare_context
from servus.modules.models.text_imports import check_config, check_folder


def install(app, tmp_path):
    folder = tmp_path / "chat-model"
    folder.mkdir(exist_ok=True)
    (folder / "config.json").write_text('{"model_type":"qwen2","max_position_embeddings":8192}')
    (folder / "tokenizer_config.json").write_text('{"chat_template":"{{ messages }}"}')
    (folder / "tokenizer.json").write_text("{}")
    (folder / "model.safetensors").write_bytes(b"test-weights")
    return app.state.text_models.register(folder)


def create(client, model_id, title="New chat"):
    response = client.post("/api/text/chats", json={"model_id": model_id, "title": title, "assistant_enabled": False})
    assert response.status_code == 201
    return response.json()


def complete(client, chat_id):
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        chat = client.get(f"/api/text/chats/{chat_id}").json()
        if chat["messages"][-1]["status"] not in {"queued", "running"}:
            return chat
        time.sleep(0.01)
    raise AssertionError("Reply did not finish")


class Recorder:
    def __init__(self, hold=None):
        self.snapshots = []
        self.hold = hold
        self.started = threading.Event()

    def reply(self, model, snapshot, settings, context, on_update):
        self.snapshots.append(copy.deepcopy(snapshot))
        usage = {
            "context_sources": [
                {"id": s["id"], "title": s["title"], "turns": len(s["turns"])} for s in snapshot["sources"]
            ],
            "input_tokens": 20,
            "omitted_turns": 0,
        }
        on_update("Partial answer", usage)
        self.started.set()
        if self.hold:
            self.hold.wait(3)
        context.check()
        return {
            "content": "Completed answer",
            "output_tokens": 4,
            "seconds": 0.1,
            "finish_reason": "stop",
            **usage,
        }


def send(client, chat, content):
    response = client.post(f"/api/text/chats/{chat['id']}/messages", json={"content": content})
    assert response.status_code == 202, response.text
    return complete(client, chat["id"])


def test_chat_only_explains_actions_without_overwriting_custom_instructions(client, app, tmp_path):
    from servus.modules.chat.prompts import CHAT_ONLY_POLICY, DEFAULT_INSTRUCTIONS, RESPONSE_FORMAT

    model = install(app, tmp_path)
    app.state.chats.engine = recorder = Recorder()
    chat = create(client, model["id"])
    assert chat["system_prompt"] == DEFAULT_INSTRUCTIONS
    assert chat["assistant_enabled"] is False
    custom = "Use short sentences. You have no web access or tools in this roleplay."
    client.patch(f"/api/text/chats/{chat['id']}", json={"system_prompt": custom})
    send(client, chat, "Check available disk space")
    send(client, chat, "Try again")
    for snapshot in recorder.snapshots:
        assert snapshot["system_prompt"].startswith(CHAT_ONLY_POLICY)
        assert snapshot["system_prompt"].count(CHAT_ONLY_POLICY) == 1
        assert snapshot["system_prompt"].count(RESPONSE_FORMAT) == 1
        assert snapshot["system_prompt"].endswith(custom)
    assert client.get(f"/api/text/chats/{chat['id']}").json()["system_prompt"] == custom


def test_new_chats_are_isolated_and_sources_are_explicit_not_transitive(client, app, tmp_path):
    model = install(app, tmp_path)
    recorder = Recorder()
    app.state.chats.engine = recorder
    secret = create(client, model["id"], "Secret notes")
    send(client, secret, "PRIVATE-ONLY-7319")
    source = create(client, model["id"], "Selected notes")
    client.patch(f"/api/text/chats/{source['id']}", json={"context_chat_ids": [secret["id"]]})
    send(client, source, "SHARED-FACT-42")
    target = create(client, model["id"], "Target")
    assert target["context_chat_ids"] == []
    send(client, target, "What facts are available?")
    assert recorder.snapshots[-1]["sources"] == []
    assert "PRIVATE-ONLY" not in json.dumps(recorder.snapshots[-1])
    client.patch(f"/api/text/chats/{target['id']}", json={"context_chat_ids": [source["id"]]})
    result = send(client, target, "Use the selected notes")
    snapshot = recorder.snapshots[-1]
    assert [s["id"] for s in snapshot["sources"]] == [source["id"]]
    assert "SHARED-FACT-42" in json.dumps(snapshot) and "PRIVATE-ONLY-7319" not in json.dumps(snapshot)
    assert len(snapshot["turns"]) == 1
    assistant = result["messages"][-1]
    saved = json.loads((Path(result["folder"]) / f"{assistant['id']}.request.json").read_text())
    assert saved["snapshot"] == snapshot
    assert assistant["context_sources"][0]["id"] == source["id"]
    client.patch(f"/api/text/chats/{target['id']}", json={"context_chat_ids": []})
    send(client, target, "Now use only this conversation")
    assert not recorder.snapshots[-1]["sources"]
    assert client.get(f"/api/text/chats/{source['id']}").json()["context_chat_ids"] == [secret["id"]]


def test_send_validation_no_model_blank_unknown_and_archived_sources(client, app, tmp_path):
    empty = client.post("/api/text/chats", json={"assistant_enabled": False}).json()
    assert client.post(f"/api/text/chats/{empty['id']}/messages", json={"content": "Hi"}).status_code == 400
    model = install(app, tmp_path)
    chat = create(client, model["id"])
    source = create(client, model["id"])
    assert client.post(f"/api/text/chats/{chat['id']}/messages", json={"content": "  "}).status_code == 422
    route = f"/api/text/chats/{chat['id']}"
    for ids in [[chat["id"]], [source["id"], source["id"]], ["missing"]]:
        assert client.patch(route, json={"context_chat_ids": ids}).status_code == 400
    assert client.patch(route, json={"context_chat_ids": ["a", "b", "c", "d", "e"]}).status_code == 422
    assert client.patch(route, json={"context_chat_ids": [source["id"]]}).status_code == 200
    client.patch(f"/api/text/chats/{source['id']}", json={"archived": True})
    result = client.post(route + "/messages", json={"content": "Hello"})
    assert result.status_code == 400 and "Restore" in result.json()["detail"]
    assert not client.get(route).json()["messages"]


def test_cancel_retains_streamed_text_blocks_duplicate_and_settings(client, app, tmp_path):
    model = install(app, tmp_path)
    release = threading.Event()
    recorder = Recorder(release)
    app.state.chats.engine = recorder
    chat = create(client, model["id"])
    route = f"/api/text/chats/{chat['id']}"
    assert client.post(route + "/messages", json={"content": "Write"}).status_code == 202
    assert recorder.started.wait(2)
    try:
        current = client.get(route).json()
        assert current["messages"][-1]["content"] == "Partial answer"
        assert client.post(route + "/messages", json={"content": "Again"}).status_code == 400
        assert client.patch(route, json={"context_chat_ids": [], "archived": True}).status_code == 400
        assert client.post(route + "/stop").status_code == 200
    finally:
        release.set()
    result = complete(client, chat["id"])
    assert result["messages"][-1]["status"] == "cancelled"
    assert result["messages"][-1]["content"] == "Partial answer"
    assert completed_turns(result["messages"]) == []


def test_chat_title_archive_export_and_persistence(client, app, tmp_path):
    model = install(app, tmp_path)
    app.state.chats.engine = Recorder()
    chat = create(client, model["id"])
    chat = send(client, chat, "Name this conversation naturally")
    assert chat["title"] == "Name this conversation naturally"
    route = f"/api/text/chats/{chat['id']}"
    changed = client.patch(
        route,
        json={
            "title": "Project notes",
            "archived": True,
            "system_prompt": "Be concise",
            "temperature": 0,
            "context_window": 2048,
        },
    ).json()
    assert client.post(route + "/messages", json={"content": "Hi"}).status_code == 400
    assert client.patch(route, json={"context_window": 1024, "max_tokens": 1024}).status_code == 400
    exported = client.get(route + "/export")
    assert exported.json() == changed
    assert "attachment" in exported.headers["content-disposition"]
    assert json.loads((Path(chat["folder"]) / "chat.json").read_text()) == changed
    restored = client.patch(route, json={"archived": False}).json()
    assert len(restored["messages"]) == 2
    assert restored["system_prompt"] == "Be concise"
    assert "messages" not in client.get("/api/text/chats").json()[0]


def test_queued_snapshot_keeps_source_as_it_was_and_queued_cancel_recovers(client, app, tmp_path):
    model = install(app, tmp_path)
    app.state.chats.engine = Recorder()
    source = create(client, model["id"], "Original title")
    send(client, source, "Original fact")
    target = create(client, model["id"])
    client.patch(f"/api/text/chats/{target['id']}", json={"context_chat_ids": [source["id"]]})
    release = threading.Event()
    app.state.jobs.submit("test", "Hold", lambda context: release.wait(3))
    try:
        queued = client.post(
            f"/api/text/chats/{target['id']}/messages", json={"content": "Read notes"}
        ).json()
        client.patch(f"/api/text/chats/{source['id']}", json={"title": "Renamed afterward"})
        request = json.loads(
            (Path(queued["folder"]) / f"{queued['messages'][-1]['id']}.request.json").read_text()
        )
        assert request["snapshot"]["sources"][0]["title"] == "Original title"
        client.post(f"/api/text/chats/{target['id']}/stop")
    finally:
        release.set()
    result = complete(client, target["id"])
    assert result["messages"][-1]["status"] == "cancelled"
    assert not result["messages"][-1]["content"]


def test_failed_worker_and_restart_show_partial_reply(client, app, tmp_path):
    model = install(app, tmp_path)
    app.state.chats.engine = Recorder()
    chat = send(client, create(client, model["id"]), "Hi")
    message = chat["messages"][-1]
    message["status"] = "running"
    app.state.store.put("chat", chat)
    job = app.state.store.get("job", message["job_id"])
    app.state.store.put("job", {**job, "status": "failed", "message": "Interrupted when the app closed."})
    result = client.get(f"/api/text/chats/{chat['id']}").json()
    assert result["messages"][-1]["status"] == "failed"
    assert result["messages"][-1]["content"] == "Completed answer"


class Tokenizer:
    last_messages = None

    def apply_chat_template(self, messages, **kwargs):
        self.last_messages = copy.deepcopy(messages)
        return {"input_ids": SimpleNamespace(shape=[1, len(json.dumps(messages))])}


def test_context_trims_whole_turns_and_records_only_included_sources():
    t = Tokenizer()
    turn = [{"role": "user", "content": "x" * 500}, {"role": "assistant", "content": "y" * 500}]
    snapshot = {
        "system_prompt": "Be helpful",
        "content": "Newest message",
        "turns": [turn],
        "sources": [{"id": "s", "title": "Long notes", "turns": [turn, turn]}],
    }
    inputs, usage = prepare_context(t, snapshot, 1024, 128)
    assert inputs["input_ids"].shape[-1] <= 896
    assert usage["context_sources"] == [] and usage["omitted_turns"] == 3
    assert t.last_messages[-1]["content"] == "Newest message"
    assert len(snapshot["sources"][0]["turns"]) == 2
    with pytest.raises(UserError, match="exceed"):
        prepare_context(t, {**snapshot, "content": "x" * 3000}, 1024, 128)


def test_model_validation_local_import_and_no_copy(app, client, tmp_path):
    model = install(app, tmp_path)
    folder = Path(model["path"])
    assert check_folder(folder)[0] == "qwen2"
    assert app.state.text_models.register(folder)["id"] == model["id"]
    for config in [
        {"model_type": "custom_remote_model"},
        {"model_type": "qwen2", "quantization_config": {"quant_method": "gptq"}},
        {"model_type": ["qwen2"]},
    ]:
        with pytest.raises(UserError):
            check_config(config)
    with pytest.raises(UserError, match="complete model folder"):
        check_folder(folder / "model.safetensors")
    (folder / "model.safetensors").unlink()
    (folder / "model.safetensors.index.json").write_text('{"weight_map":{"a":"../outside.safetensors"}}')
    with pytest.raises(UserError, match="unsupported path"):
        check_folder(folder)
    (folder / "model.safetensors.index.json").write_text('{"weight_map":{"a":[]}}')
    with pytest.raises(UserError, match="unsupported path"):
        check_folder(folder)


def test_hub_inspection_selects_only_pinned_inference_assets(app, tmp_path, monkeypatch):
    model = install(app, tmp_path)
    folder = Path(model["path"])
    names = [
        "config.json",
        "tokenizer_config.json",
        "tokenizer.json",
        "model.safetensors",
        "modeling_custom.py",
        "pytorch_model.bin",
        "optimizer.pt",
        "README.md",
    ]
    info = SimpleNamespace(
        sha="a" * 40,
        siblings=[SimpleNamespace(rfilename=name, size=20) for name in names],
        card_data=SimpleNamespace(to_dict=lambda: {"license": "apache-2.0"}),
    )
    monkeypatch.setattr(
        "servus.modules.models.text_imports.HfApi",
        lambda **kw: SimpleNamespace(model_info=lambda *a, **kw: info),
    )
    downloaded = []

    def config_download(repo, name, **kwargs):
        downloaded.append((name, kwargs["revision"]))
        return folder / name

    monkeypatch.setattr("servus.modules.models.text_imports.hf_hub_download", config_download)
    inspected = app.state.text_models.inspect("owner/chat-model", "temporary-token")
    assert inspected["revision"] == "a" * 40
    assert set(inspected["files"]) == set(names) - {"modeling_custom.py", "pytorch_model.bin", "optimizer.pt"}
    assert all(revision == "a" * 40 for _, revision in downloaded)
    assert "temporary-token" not in json.dumps(inspected)


@pytest.mark.parametrize("weight_size", [512, None])
def test_assistant_can_inspect_unsupported_models_without_allowing_import(
    app, tmp_path, monkeypatch, weight_size
):
    config = tmp_path / "config.json"
    config.write_text('{"model_type":"qwen3_5"}')
    sizes = {"config.json": 32, "tokenizer_config.json": 64, "model.safetensors": weight_size}
    info = SimpleNamespace(
        sha="a" * 40,
        siblings=[SimpleNamespace(rfilename=name, size=size) for name, size in sizes.items()],
        card_data=SimpleNamespace(to_dict=lambda: {"license": "apache-2.0"}),
    )
    monkeypatch.setattr(
        "servus.modules.models.text_imports.HfApi",
        lambda **kw: SimpleNamespace(model_info=lambda *a, **kw: info),
    )
    fetched = []

    def download_metadata(repo, filename, **kwargs):
        fetched.append(filename)
        assert filename == "config.json", "Inspection must not fetch weight files"
        return config

    monkeypatch.setattr("servus.modules.models.text_imports.hf_hub_download", download_metadata)
    preview = app.state.text_models.inspect("owner/unsupported", require_compatible=False)
    assert preview["can_import"] is False
    assert "supported" in preview["compatibility_reason"]
    assert preview["license"] == "apache-2.0"
    assert preview["weight_size_bytes"] == weight_size
    assert preview["repository_size_bytes"] == (608 if weight_size is not None else None)
    with pytest.raises(UserError, match="supported"):
        app.state.text_models.inspect("owner/unsupported")
    assert fetched == ["config.json", "config.json"]
