import os
import threading
import time

import pytest
from test_text import create, install

from servus.core.config import UserError
from servus.core.model_execution import residency_key


def eventually(predicate):
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        if predicate():
            return
        time.sleep(0.01)
    raise AssertionError("Model selection did not settle")


@pytest.fixture
def selection(app, client, tmp_path, monkeypatch):
    runtime, focus = app.state.runtime, app.state.chats.residency
    state = {}
    loads = []
    hold, started = threading.Event(), threading.Event()
    hold.set()
    failure = [False]

    def status():
        return {
            "alive": bool(state),
            "busy": False,
            "server_pid": os.getpid(),
            "idle_minutes": 0,
            "idle_seconds": 0,
            **state,
        }

    def unload(**kwargs):
        state.clear()
        return status()

    class Engine:
        def preload(self, model, options, context):
            loads.append(model["id"])
            started.set()
            assert hold.wait(5)
            context.check()
            if failure[0]:
                raise UserError("Fixture model cannot load")
            if model.get("execution") == "provider":
                unload()
                return {"provider": True}
            state.update(loaded_id=model["id"], resident_key=residency_key(model, options))
            return {"model_id": model["id"]}

        def reply(self, model, snapshot, settings, context, on_update):
            self.preload(model, settings, context)
            on_update("Saved reply", {})
            return {"content": "Saved reply"}

    monkeypatch.setattr(runtime, "status", status)
    monkeypatch.setattr(runtime, "unload", unload)
    app.state.chats.engine = Engine()
    first = install(app, tmp_path)
    second = app.state.store.put("text_model", {**first, "id": "second-model", "name": "Second"})
    a = create(client, first["id"], "A")
    b = create(client, second["id"], "B")
    c = create(client, first["id"], "C")
    yield focus, state, loads, (a, b, c), hold, started, failure
    hold.set()


def activate(client, chat):
    result = client.post(f"/api/text/chats/{chat['id']}/activate", json={})
    assert result.status_code == 202, result.text
    return result.json()


def ready(focus, chat):
    eventually(lambda: focus.status() is not None and focus.status()["phase"] == "ready")
    assert focus.status()["chat_id"] == chat["id"]


def test_selection_reuses_shared_weights_and_respects_changed_allocation(client, selection):
    focus, state, loads, (a, b, c), *_ = selection
    activate(client, a)
    ready(focus, a)
    activate(client, c)
    ready(focus, c)
    assert loads == [a["model_id"]]
    client.patch(f"/api/text/chats/{c['id']}", json={"context_limit": 4096})
    activate(client, c)
    ready(focus, c)
    assert len(loads) == 2
    activate(client, b)
    ready(focus, b)
    assert state["loaded_id"] == b["model_id"]
    assert not client.get(f"/api/text/chats/{a['id']}").json()["messages"]


def test_active_work_finishes_before_only_latest_selection_loads(client, app, selection):
    focus, state, loads, (a, b, c), *_ = selection
    release, started = threading.Event(), threading.Event()

    def work(context):
        started.set()
        assert release.wait(5)
        state.update(loaded_id="older-job-model", resident_key="older")
        return {"completed_work": True}

    job = app.state.jobs.submit("text", "Earlier reply", work)
    assert started.wait(2)
    try:
        for chat in (a, b, c):
            assert activate(client, chat)["phase"] == "waiting"
        assert not loads
    finally:
        release.set()
    ready(focus, c)
    assert loads == [c["model_id"]]
    assert app.state.store.get("job", job["id"])["result"] == {"completed_work": True}


def test_new_selection_during_preload_is_coalesced_without_cancel(client, selection):
    focus, _, loads, (a, b, c), hold, started, _ = selection
    hold.clear()
    activate(client, a)
    assert started.wait(2)
    activate(client, b)
    # C uses A's model, so it can reuse the load already in progress.
    activate(client, c)
    hold.set()
    ready(focus, c)
    assert loads == [a["model_id"]]


def test_downloads_do_not_delay_selection_and_manual_unload_stays_off(client, app, selection):
    focus, _, loads, (a, _, _), *_ = selection
    release, started = threading.Event(), threading.Event()
    app.state.jobs.submit("download", "Held download", lambda c: (started.set(), release.wait(5)))
    assert started.wait(2)
    try:
        activate(client, a)
        ready(focus, a)
        assert client.post("/api/runtime/unload", json={}).status_code == 200
        assert focus.status() is None
    finally:
        release.set()
    eventually(lambda: not app.state.jobs.futures)
    for _ in range(3):
        client.get(f"/api/text/chats/{a['id']}")
        client.get("/api/runtime")
    assert loads == [a["model_id"]]
    activate(client, a)
    ready(focus, a)
    assert len(loads) == 2


def test_failed_preload_does_not_loop_and_explicit_selection_retries(client, app, selection):
    focus, _, loads, (a, _, _), _, _, failure = selection
    failure[0] = True
    activate(client, a)
    eventually(lambda: focus.status()["phase"] == "error")
    app.state.jobs.submit("text", "Unrelated task", lambda c: {})
    eventually(lambda: not app.state.jobs.futures)
    assert len(loads) == 1
    failure[0] = False
    activate(client, a)
    ready(focus, a)
    assert len(loads) == 2


def test_archived_pending_chat_is_not_loaded(client, app, selection):
    focus, _, loads, (a, _, _), *_ = selection
    release, started = threading.Event(), threading.Event()
    app.state.jobs.submit("text", "Held reply", lambda c: (started.set(), release.wait(5)))
    assert started.wait(2)
    try:
        activate(client, a)
        assert client.patch(f"/api/text/chats/{a['id']}", json={"archived": True}).status_code == 200
    finally:
        release.set()
    eventually(lambda: not app.state.jobs.futures)
    assert focus.status() is None and not loads
    assert client.post(f"/api/text/chats/{a['id']}/activate", json={}).status_code == 400


def test_sending_from_another_window_updates_last_interaction(client, app, selection):
    focus, _, _, (a, b, _), *_ = selection
    activate(client, a)
    ready(focus, a)
    response = client.post(f"/api/text/chats/{b['id']}/messages", json={"content": "Hello"})
    assert response.status_code == 202
    ready(focus, b)
    eventually(lambda: not app.state.jobs.futures)
    assert client.get(f"/api/text/chats/{b['id']}").json()["messages"][-1]["content"] == "Saved reply"


def test_first_send_selects_chat_but_browsing_and_configuration_do_not(client, app, selection):
    focus, state, loads, (a, b, _), *_ = selection
    assert focus.status() is None
    client.get(f"/api/text/chats/{b['id']}")
    assert focus.status() is None and not loads
    assert client.post(f"/api/text/chats/{a['id']}/messages", json={"content": "Hello"}).status_code == 202
    ready(focus, a)
    original_key = state["resident_key"]
    client.get(f"/api/text/chats/{b['id']}")
    assert client.patch(f"/api/text/chats/{a['id']}", json={"model_id": b["model_id"]}).status_code == 200
    assert focus.status()["model_id"] == a["model_id"]
    # Other compute work must restore the model/settings from the last send,
    # rather than silently applying an unsent model selection.
    state.clear()
    app.state.jobs.submit("text", "Temporary work", lambda c: {})
    ready(focus, a)
    assert state["loaded_id"] == a["model_id"] and state["resident_key"] == original_key
    assert client.post(f"/api/text/chats/{b['id']}/messages", json={"content": "Hi"}).status_code == 202
    ready(focus, b)
    assert state["loaded_id"] == b["model_id"]


def test_failed_reply_does_not_reload_until_another_send(client, app, selection):
    focus, _, loads, (a, _, _), _, _, failure = selection
    failure[0] = True
    client.post(f"/api/text/chats/{a['id']}/messages", json={"content": "Hello"})
    eventually(lambda: focus.status()["phase"] == "error")
    app.state.jobs.submit("text", "Unrelated task", lambda c: {})
    eventually(lambda: not app.state.jobs.futures)
    assert len(loads) == 1
    failure[0] = False
    client.post(f"/api/text/chats/{a['id']}/messages", json={"content": "Try again"})
    ready(focus, a)
    assert len(loads) == 2


def test_provider_selection_never_calls_the_remote_provider():
    from servus.runtime.model_router import ModelRouter

    class Local:
        unloaded = False

        def unload(self):
            self.unloaded = True

    local = Local()
    router = ModelRouter(None, local, object())
    assert router.preload({"execution": "provider"}, {}, None) == {"provider": True}
    assert local.unloaded
