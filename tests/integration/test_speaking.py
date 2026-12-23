import hashlib
import io
import time
import wave
from dataclasses import replace

import numpy as np
import pytest

from servus.core.config import UserError
from servus.modules.models.catalog.metadata import LISTENERS, VOICES, normalize
from servus.modules.speaking import service
from servus.modules.speaking.language import guess_language
from servus.runtime.dictation import SAMPLE_RATE, audio_pieces
from servus.runtime.speech import SpeechRuntime, encode, readable, split_text


def finish(app, job_id):
    deadline = time.monotonic() + 10
    while (job := app.state.store.get("job", job_id))["status"] in {"queued", "running"}:
        assert time.monotonic() < deadline
        time.sleep(0.02)
    return job


@pytest.fixture
def voices(app, monkeypatch):
    """Voices that are there and hum instead of speaking."""
    said = []
    monkeypatch.setattr(app.state.speaking, "ready", lambda: True)

    def say(folder, parts, **options):
        said.append((parts, options))
        return np.sin(np.arange(8820) / 20).astype(np.float32) * 0.3, 44100

    monkeypatch.setattr(app.state.speaking.runtime, "say", say)
    return said


def test_only_what_a_person_would_read_is_read():
    text = readable(
        "## Title\n**Hello** [there](https://a.b) 🙂 , see https://x.y\n- one\n```py\ncode()\n```\nEnd"
    )
    assert text == "Title.\nHello there, see.\none.\nEnd."
    parts = split_text("One sentence. " * 60)
    assert len(parts) > 1 and all(len(part) <= 280 for part in parts)
    assert " ".join(parts) == ("One sentence. " * 60).strip()
    assert max(map(len, split_text("word " * 300))) <= 280


@pytest.mark.parametrize(
    ("text", "hint", "language"),
    [
        ("The picture is ready and you can find it in your files.", "hu", "en"),
        ("Kész a kép, és meg is nézheted a fájlok között.", "en", "hu"),
        ("La imagen está lista y puedes verla en los archivos.", "en", "es"),
        ("Картинка готова, она лежит в файлах.", "en", "ru"),
        ("画像の準備ができました。", "en", "ja"),
        ("图片已经准备好了。", "en", "zh"),
        ("تصویر تیار ہے اور فائلوں میں موجود ہے۔", "en", "ur"),
        ("Rendben!", "hu", "hu"),
    ],
)
def test_the_language_is_guessed_from_the_text(text, hint, language):
    assert guess_language(text, hint) == language


def test_nothing_is_downloaded_until_somebody_asks(client, app):
    status = client.get("/api/speaking/status").json()
    assert not status["ready"] and len(status["voices"]) == 10 and not app.state.speaking.folder.exists()
    response = client.post("/api/speaking/say", json={"text": "Hello"})
    assert response.status_code == 400 and "Get the voices" in response.json()["detail"]
    assert client.put("/api/speaking/preferences", json={"voice": "X9"}).status_code == 422


def test_the_voices_are_verified_and_can_be_removed(client, app, monkeypatch):
    content = b"voice"
    small = replace(
        service.SUPERTONIC, files={"onnx/a.onnx": (len(content), hashlib.sha256(content).hexdigest())}
    )
    monkeypatch.setattr(service, "SUPERTONIC", small)

    def download(repo, revision, files, sizes, target, token, context):
        (target / "onnx").mkdir(parents=True, exist_ok=True)
        (target / "onnx/a.onnx").write_bytes(content)

    monkeypatch.setattr(app.state.speaking.downloader, "download", download)
    job = client.post("/api/speaking/setup").json()["setup_job"]
    assert finish(app, job["id"])["status"] == "completed"
    assert client.get("/api/speaking/status").json()["ready"]
    assert not client.delete("/api/speaking/model").json()["ready"]
    assert not app.state.speaking.folder.exists()


def test_a_text_is_read_part_by_part_in_the_chosen_voice(client, app, voices):
    client.put("/api/speaking/preferences", json={"voice": "M2", "speed": 1.2})
    text = "This is a sentence that is read aloud. " * 20
    response = client.post("/api/speaking/say", json={"text": text, "part": 1})
    assert response.status_code == 200 and int(response.headers["x-servus-parts"]) > 1
    with wave.open(io.BytesIO(response.content)) as sound:
        assert sound.getframerate() == 44100
    parts, options = voices[0]
    assert len(parts) == 1 and options["voice"] == "M2" and options["speed"] == 1.2
    assert options["language"] == "en"
    assert client.post("/api/speaking/say", json={"text": text, "part": 99}).status_code == 400
    refused = client.post("/api/speaking/say", json={"text": "图片已经准备好了。"})
    assert refused.status_code == 400 and "Chinese" in refused.json()["detail"]
    assert client.post("/api/speaking/say", json={"text": "** 🙂 **"}).status_code == 400


def test_a_text_becomes_a_sound_file_whose_words_can_be_written_down(client, app, voices, monkeypatch):
    job = client.post("/api/speaking/files", json={"text": "Good morning.", "name": "Morning"}).json()
    file = finish(app, job["id"])["result"]["file"]
    assert file["name"] == "Morning.mp3" and file["kind"] == "audio"
    content = client.get(f"/api/files/{file['id']}/content")
    assert content.headers["content-type"] == "audio/mpeg"
    assert "attachment" not in content.headers.get("content-disposition", "")
    assert client.get(f"/api/files/{file['id']}/preview").json()["text"] == ""

    listener = app.state.dictation
    monkeypatch.setattr(listener, "ready", lambda *_: True)
    heard = {"text": "Good morning.", "language": "en"}
    monkeypatch.setattr(listener.runtime, "transcribe", lambda *_, **__: heard)
    job = client.post(f"/api/files/{file['id']}/transcribe").json()
    assert finish(app, job["id"])["result"]["text"] == "Good morning."
    assert client.get(f"/api/files/{file['id']}/preview").json()["text"] == "Good morning."


def test_the_assistant_speaks_and_listens(client, app, voices, monkeypatch):
    chat = client.post("/api/text/chats", json={}).json()
    actor = {"source": "assistant", "chat_id": chat["id"]}
    tools = app.state.app_tools
    job = tools.invoke(
        "create_speech", {"text": "Hello", "name": "Greeting", "voice": "male", "request_id": "1"}, actor
    )
    assert finish(app, job["id"])["status"] == "completed" and voices[0][1]["voice"] == "M1"
    monkeypatch.setattr(app.state.dictation, "ready", lambda *_: True)
    monkeypatch.setattr(
        app.state.dictation.runtime, "transcribe", lambda *_, **__: {"text": "Hello", "language": "en"}
    )
    job = tools.invoke("read_file", {"name": "Greeting.mp3", "request_id": "2"}, actor)
    assert finish(app, job["id"])["result"]["text"] == "Hello"
    # It is kept, so the second time needs no listening.
    assert tools.invoke("read_file", {"name": "Greeting.mp3", "request_id": "3"}, actor)["text"] == "Hello"


def test_long_recordings_are_cut_where_it_is_quiet(tmp_path):
    rate = 44100
    second = np.sin(np.arange(rate) / 10).astype(np.float32) * 0.5
    silence = np.zeros(rate // 2, dtype=np.float32)
    sound = np.concatenate([np.tile(second, 25), silence, np.tile(second, 20)])
    path = tmp_path / "talk.wav"
    path.write_bytes(encode(sound, rate, "wav"))
    pieces = list(audio_pieces(path))
    assert len(pieces) == 2 and pieces[-1][1] == 1
    assert 25 <= len(pieces[0][0]) / 2 / SAMPLE_RATE <= 25.6
    broken = tmp_path / "broken.mp3"
    broken.write_bytes(b"not a sound")
    with pytest.raises(UserError, match="could not be read"):
        list(audio_pieces(broken))


def test_the_voices_are_loaded_once_and_let_go(tmp_path):
    loaded = []

    class Fake:
        rate = 1000

        def __init__(self, folder, threads):
            loaded.append(folder)

        def say(self, text, voice, language, speed):
            return np.ones(100, dtype=np.float32)

    runtime = SpeechRuntime(load=Fake)
    options = {"voice": "F1", "language": "en", "speed": 1, "threads": 1, "check": lambda: None}
    sound, rate = runtime.say(tmp_path, ["one", "two"], **options)
    assert rate == 1000 and len(sound) > 200
    runtime.say(tmp_path, ["three"], **options)
    assert len(loaded) == 1
    runtime.release()
    runtime.say(tmp_path, ["four"], **options)
    assert len(loaded) == 2
    runtime.close()


def test_the_model_database_installs_the_speech_models_servus_can_run(client, app, monkeypatch):
    for repo in (*VOICES, *LISTENERS):
        record = normalize({"id": repo, "sha": "a" * 40, "siblings": []})
        assert record["runner"] == "speech"
        app.state.store.put("catalog_model", record)
    started = []
    monkeypatch.setattr(app.state.speaking, "setup", lambda: started.append("voices") or {"setup_job": {}})
    monkeypatch.setattr(app.state.dictation, "setup", lambda name: started.append(name) or {"setup_job": {}})
    for repo in (next(iter(VOICES)), next(repo for repo, name in LISTENERS.items() if name == "large")):
        assert client.post("/api/catalog/install", json={"repo": repo}).status_code == 202
    assert started == ["voices", "large"]
