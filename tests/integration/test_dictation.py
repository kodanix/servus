import hashlib
import io
import threading
import time
import wave
from dataclasses import replace

import pytest

from servus.core.config import Cancelled, UserError
from servus.modules.dictation import service
from servus.runtime.dictation import DictationRuntime, decode_audio


def audio(seconds=1, rate=8000):
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as output:
        output.setparams((1, 2, rate, 0, "NONE", "not compressed"))
        output.writeframes(b"\0\0" * int(seconds * rate))
    return buffer.getvalue()


def test_audio_validation_and_resampling():
    waveform = decode_audio(audio())
    assert waveform.dtype.name == "float32"
    assert len(waveform) == 16000
    with pytest.raises(UserError, match="could not be read"):
        decode_audio(b"not audio")
    with pytest.raises(UserError, match="two minutes"):
        decode_audio(audio(121))


def test_status_is_passive_and_audio_requires_setup(client, app):
    status = client.get("/api/dictation/status").json()
    assert status["runtime_available"] and not status["ready"]
    assert not app.state.dictation.folder.exists()
    assert not app.state.store.list("job")
    response = client.post("/api/dictation/transcribe", content=audio())
    assert response.status_code == 400
    assert "Set up" in response.json()["detail"]
    assert not app.state.dictation.folder.exists()


def test_audio_is_transient_and_bounded(client, app, monkeypatch):
    calls = []
    monkeypatch.setattr(app.state.dictation, "ready", lambda *_: True)

    def transcribe(folder, data, cancel, options=None):
        calls.append((data, cancel))
        return {"text": "Jó reggelt", "language": "hu", "language_probability": 0.95, "seconds": 1}

    monkeypatch.setattr(app.state.dictation.runtime, "transcribe", transcribe)
    response = client.post("/api/dictation/transcribe", content=audio())
    assert response.status_code == 200
    assert response.json()["language"] == "hu"
    assert calls[0][0] == audio()
    assert calls[0][1].is_set()
    assert not app.state.dictation.folder.exists()
    assert not app.state.store.list("job")
    assert client.post("/api/dictation/transcribe", content=b"").status_code == 400
    monkeypatch.setattr(service, "MAX_AUDIO_BYTES", 3)
    assert client.post("/api/dictation/transcribe", content=b"large").status_code == 400


def wait_job(app, job_id):
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        job = app.state.store.get("job", job_id)
        if job["status"] not in {"queued", "running"}:
            return job
        time.sleep(0.01)
    pytest.fail("Speech setup did not finish")


def test_download_is_explicit_deduplicated_verified_and_recoverable(client, app, monkeypatch):
    content = b"verified fixture"
    files = {"model.bin": (len(content), hashlib.sha256(content).hexdigest())}
    small = replace(service.MODELS["small"], files=files)
    monkeypatch.setitem(service.MODELS, "small", small)
    entered, release = threading.Event(), threading.Event()
    bad = True

    def download(repo, revision, files, sizes, target, token, context):
        assert token is False and revision == small.revision
        entered.set()
        assert release.wait(3)
        (target / "model.bin").write_bytes(b"broken" if bad else content)

    monkeypatch.setattr(app.state.dictation.downloader, "download", download)
    first = client.post("/api/dictation/setup").json()["setup_job"]
    assert entered.wait(3)
    assert first["lane"] == "download"
    assert client.post("/api/dictation/setup").json()["setup_job"]["id"] == first["id"]
    release.set()
    assert wait_job(app, first["id"])["status"] == "failed"
    assert not app.state.dictation.ready()
    assert not (app.state.dictation.folder / "model.bin").exists()
    bad = False
    retry = app.state.jobs.retry(first["id"])
    assert wait_job(app, retry["id"])["status"] == "completed"
    assert app.state.dictation.ready()
    restored = service.Dictation(
        app.state.store, app.state.jobs, app.state.dictation.downloader, app.state.dictation.runtime
    )
    assert restored.status()["ready"]
    assert client.post("/api/dictation/setup").json()["setup_job"]["id"] == retry["id"]


def echo_worker(pipe, path):
    import os

    while True:
        request = pipe.recv()
        if request is None:
            return
        pipe.send(("result", {"text": request["data"].decode(), "path": path, "pid": os.getpid()}))


def hanging_worker(pipe, path):
    time.sleep(30)


def error_worker(pipe, path):
    pipe.recv()
    pipe.send(("error", "Speech fixture failed"))
    pipe.close()


def test_disposable_worker_replies_and_recovers_after_error(tmp_path):
    runtime = DictationRuntime(target=error_worker)
    with pytest.raises(UserError, match="fixture failed"):
        runtime.transcribe(tmp_path, b"hello", threading.Event())
    runtime.target = echo_worker
    assert runtime.transcribe(tmp_path, b"hello", threading.Event())["text"] == "hello"
    runtime.close()
    with pytest.raises(Cancelled):
        runtime.transcribe(tmp_path, b"hello", threading.Event())


def test_worker_timeout_cancel_and_single_recording(tmp_path):
    runtime = DictationRuntime(target=hanging_worker, timeout=0.2)
    with pytest.raises(UserError, match="took too long"):
        runtime.transcribe(tmp_path, b"hello", threading.Event())
    cancel = threading.Event()
    runtime.timeout = 5
    timer = threading.Timer(0.2, cancel.set)
    timer.start()
    with pytest.raises(Cancelled):
        runtime.transcribe(tmp_path, b"hello", cancel)
    timer.join()
    runtime.lock.acquire()
    try:
        with pytest.raises(UserError, match="Another dictation"):
            runtime.transcribe(tmp_path, b"hello", threading.Event())
    finally:
        runtime.lock.release()
    import multiprocessing

    assert not [p for p in multiprocessing.active_children() if p.name == "Servus-dictation"]


def test_warm_worker_reuses_process_then_releases_it(tmp_path):
    runtime = DictationRuntime(target=echo_worker, warm_seconds=1)
    try:
        first = runtime.transcribe(tmp_path, b"first", threading.Event())
        second = runtime.transcribe(tmp_path, b"second", threading.Event())
        assert first["pid"] == second["pid"]
        assert second["text"] == "second"
        deadline = time.monotonic() + 3
        while runtime.status()["warm"] and time.monotonic() < deadline:
            time.sleep(0.05)
        assert not runtime.status()["warm"]
        runtime.configure(0)
        runtime.transcribe(tmp_path, b"third", threading.Event())
        assert not runtime.status()["warm"]
    finally:
        runtime.close()


def test_speech_preferences_context_bounds_and_privacy(client, app, monkeypatch):
    import base64

    calls = []
    monkeypatch.setattr(app.state.dictation, "ready", lambda *_: True)
    monkeypatch.setattr(
        app.state.dictation.runtime,
        "transcribe",
        lambda folder, data, cancel, options: calls.append(options) or {"text": "fixture"},
    )
    settings = {"warm_seconds": 0, "hotwords": "pull request, Kubernetes", "use_draft_context": True}
    assert client.put("/api/dictation/preferences", json=settings).status_code == 200
    context = "Magyar notes with English words"
    response = client.post(
        "/api/dictation/transcribe",
        content=audio(),
        headers={"X-Servus-Dictation-Context": base64.b64encode(context.encode()).decode()},
    )
    assert response.status_code == 200
    assert calls[-1]["cpu_threads"] >= 1
    assert {key: value for key, value in calls[-1].items() if key != "cpu_threads"} == {
        "hotwords": settings["hotwords"],
        "context": context,
    }
    assert context not in str(app.state.store.snapshot())
    settings["use_draft_context"] = False
    client.put("/api/dictation/preferences", json=settings)
    client.post(
        "/api/dictation/transcribe",
        content=audio(),
        headers={"X-Servus-Dictation-Context": base64.b64encode(context.encode()).decode()},
    )
    assert calls[-1]["context"] == ""
    assert (
        client.post(
            "/api/dictation/transcribe", content=audio(), headers={"X-Servus-Dictation-Context": "@@@"}
        ).status_code
        == 400
    )
    assert client.put("/api/dictation/preferences", json={**settings, "warm_seconds": 301}).status_code == 422


def test_multilingual_dictation_preserves_segments_and_passes_context(monkeypatch):
    from types import SimpleNamespace

    from servus.runtime import dictation

    options = []

    def transcribe(audio, **kwargs):
        options.append(kwargs)
        return iter(
            [SimpleNamespace(text=" Magyar "), SimpleNamespace(text=" pull request ")]
        ), SimpleNamespace(language="hu", language_probability=0.91)

    monkeypatch.setattr(dictation, "decode_audio", lambda data: [0] * 16000)
    result = dictation.transcribe_audio(
        "unused",
        b"fixture",
        model=SimpleNamespace(transcribe=transcribe),
        options={"context": "Hungarian discussion about code", "hotwords": "pull request"},
    )
    assert result["text"] == "Magyar pull request"
    assert result["language"] == "hu"
    assert options[0]["language"] is None
    assert options[0]["multilingual"] is True
    assert options[0]["task"] == "transcribe"
    assert options[0]["condition_on_previous_text"] is False
    assert options[0]["hotwords"] == "pull request"
    assert options[0]["initial_prompt"] == "Hungarian discussion about code"
