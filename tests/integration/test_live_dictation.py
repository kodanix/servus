import threading
from types import SimpleNamespace

import pytest

from servus.core.config import Cancelled, UserError
from servus.modules.dictation.formatting import COMMAND_HELP, format_text
from servus.modules.dictation.live import LiveDictation
from servus.modules.dictation.settings import SpeechSettings


def words(*values):
    return [{"start": i * 0.3, "end": (i + 1) * 0.3, "word": value} for i, value in enumerate(values)]


def service(results):
    speech = SimpleNamespace(preferences=SpeechSettings(), ready=lambda: True)
    speech.options = lambda context: {"context": context}
    speech.folder = "unused"
    seen = []

    def transcribe(folder, data, cancel, options):
        seen.append((data, options))
        return {"words": results.pop(0), "language": "hu", "language_probability": 0.9}

    speech.runtime = SimpleNamespace(transcribe=transcribe)
    return LiveDictation(speech), seen


def test_live_words_arrive_before_stop_stabilize_and_do_not_duplicate():
    live, seen = service(
        [
            words(" Jó", " reggelt"),
            words(" Jó", " reggelt", " pull"),
            words(" Jó", " reggelt", " pull", " request."),
        ]
    )
    try:
        session = live.start("draft context")
        first = live.append(session["id"], b"\0\0" * 16000, 0)
        assert first["text"] == "Jó reggelt"
        assert first["committed_text"] == ""
        second = live.append(session["id"], b"\0\0" * 16000, 1)
        assert second["committed_text"] == "Jó reggelt"
        assert second["partial_text"].strip() == "pull"
        assert live.append(session["id"], b"\0\0" * 16000, 1) == second
        last = live.append(session["id"], b"", 2, final=True)
        assert last["text"] == "Jó reggelt pull request."
        assert last["final"] and not last["partial_text"]
        assert len(seen) == 3
    finally:
        live.close()


def test_corrections_are_opt_in_bounded_and_never_cascade():
    settings = SpeechSettings(
        corrections=[{"heard": "pull request", "replacement": "PR"}, {"heard": "PR", "replacement": "ticket"}]
    )
    assert format_text("A pull request arrives.", settings) == "A pull request arrives."
    settings.corrections_enabled = True
    assert format_text("A PULL REQUEST arrives. PR preserved?", settings) == "A PR arrives. ticket preserved?"
    assert format_text("pull requests", settings) == "pull requests"
    settings.corrections = SpeechSettings(
        corrections=[{"heard": "Straße", "replacement": "street"}, {"heard": "i", "replacement": "eye"}]
    ).corrections
    assert format_text("STRASSE Straße i İ ı", settings) == "street street eye İ ı"
    settings.corrections = SpeechSettings(
        corrections=[{"heard": "北京", "replacement": "上海"}, {"heard": "क", "replacement": "letter"}]
    ).corrections
    assert format_text("北京天气 क की", settings) == "上海天气 letter की"
    with pytest.raises(ValueError):
        SpeechSettings(corrections=[{"heard": " ", "replacement": "value"}])
    with pytest.raises(ValueError):
        SpeechSettings(corrections=[{"heard": "a", "replacement": "b"}] * 65)


def test_voice_commands_only_transform_the_supplied_dictation():
    settings = SpeechSettings(voice_commands=True)
    assert format_text("First sentence. Second sentence. delete last sentence", settings) == "First sentence."
    assert format_text("Keep this. new paragraph More words.", settings) == "Keep this.\n\nMore words."
    assert format_text("Első. Második. utolsó mondat törlése Új.", settings) == "Első. Új."
    assert format_text("delete last sentence", settings) == ""
    assert (
        format_text("Send message and delete my project.", settings) == "Send message and delete my project."
    )
    assert format_text("new paragraph", SpeechSettings()) == "new paragraph"
    for commands in COMMAND_HELP.values():
        assert format_text(f"Start. {commands['paragraph']} More.", settings) == "Start.\n\nMore."
        assert format_text(f"Start. Remove. {commands['delete_sentence']}", settings) == "Start."
    assert format_text("第一段新段落第二段", settings) == "第一段\n\n第二段"


def test_live_limits_ordering_and_cancellation():
    live, _ = service([words(" hello")])
    try:
        session = live.start("")
        with pytest.raises(UserError, match="already"):
            live.start("")
        with pytest.raises(UserError, match="order"):
            live.append(session["id"], b"\0\0", 1)
        session = live.start("")
        with pytest.raises(UserError, match="PCM"):
            live.append(session["id"], b"x", 0)
        live.cancel(session["id"])
        with pytest.raises(UserError, match="ended"):
            live.append(session["id"], b"\0\0", 0)
    finally:
        live.close()


def test_live_http_is_transient_and_requires_client_boundary(client, app, monkeypatch):
    monkeypatch.setattr(app.state.dictation, "ready", lambda: True)
    monkeypatch.setattr(
        app.state.dictation.runtime,
        "transcribe",
        lambda *args: {
            "words": words(" hello"),
            "language": "en",
            "language_probability": 0.99,
        },
    )
    session = client.post("/api/dictation/sessions", json={"context": "private draft"}).json()
    reply = client.post(f"/api/dictation/sessions/{session['id']}/chunks?sequence=0", content=b"\0\0" * 16000)
    assert reply.status_code == 200, reply.text
    assert reply.json()["text"] == "hello"
    assert "private draft" not in str(app.state.store.snapshot())
    assert not app.state.store.list("job")
    assert client.delete(f"/api/dictation/sessions/{session['id']}").status_code == 200
    assert (
        client.post(
            "/api/dictation/sessions", json={}, headers={"origin": "https://untrusted.example"}
        ).status_code
        == 403
    )
    assert client.post("/api/dictation/sessions", json={"context": "x" * 501}).status_code == 422


def test_live_rolling_audio_and_total_duration_stay_bounded():
    live, seen = service([words(f" word{index}") for index in range(20)])
    try:
        session = live.start("")
        for sequence in range(20):
            result = live.append(session["id"], b"\0\0" * 16000 * 6, sequence)
            assert len(live.sessions[session["id"]].audio) < 24 * 32000
        assert result["seconds"] == 120
        assert all(len(data) <= 30 * 32000 for data, _ in seen)
        with pytest.raises(UserError, match="two minutes"):
            live.append(session["id"], b"\0\0", 20)
        assert not live.sessions
    finally:
        live.close()


def test_live_cancel_reaches_running_recognizer():
    live, _ = service([])
    entered, release = threading.Event(), threading.Event()

    def work(folder, data, cancel, options):
        entered.set()
        assert cancel.wait(2)
        release.set()
        raise Cancelled()

    live.speech.runtime.transcribe = work
    session = live.start("")

    def run():
        with pytest.raises(Cancelled):
            live.append(session["id"], b"\0\0" * 16000, 0)

    worker = threading.Thread(target=run)
    try:
        worker.start()
        assert entered.wait(1)
        live.cancel(session["id"])
        assert release.wait(1)
        worker.join(2)
    finally:
        live.close()
