"""Reads texts aloud with voices that run on this computer, and saves them as sound files."""

import importlib.util
import os
import threading

from pydantic import Field

from servus.core.config import Cancelled, UserError
from servus.infrastructure.persistence.resource_settings import ResourceSettings
from servus.modules.chat.schemas import Strict
from servus.modules.speaking.language import LANGUAGES, guess_language
from servus.modules.speaking.model import SUPERTONIC, VOICES

MAX_CHARACTERS = 40_000
SETTINGS = "speaking"


class SpeakingSettings(Strict):
    voice: str = Field(default="F1", pattern="^[FM][1-5]$")
    speed: float = Field(default=1.05, ge=0.7, le=1.6)


class Speaking:
    def __init__(self, store, jobs, downloader, runtime, files, text):
        """`text` prepares what is read: a way to clean it, to split it and to write a sound file."""
        self.store, self.jobs, self.downloader = store, jobs, downloader
        self.runtime, self.files, self.text = runtime, files, text
        self.folder = store.settings.data_dir / "speech-models" / SUPERTONIC.folder_name
        try:
            self.preferences = SpeakingSettings.model_validate(
                {k: v for k, v in store.get("settings", SETTINGS).items() if k != "id"}
            )
        except UserError:
            self.preferences = SpeakingSettings()
        self.setup_job_id = next(
            (job["id"] for job in store.list("job") if job["kind"] == "speaking-setup"), None
        )
        self.jobs.retry_handlers["speaking-setup"] = lambda payload, token=None: self.setup(force=True)[
            "setup_job"
        ]

    def ready(self):
        return SUPERTONIC.ready(self.folder)

    def status(self):
        available = all(importlib.util.find_spec(name) for name in ("onnxruntime", "av", "numpy"))
        return {
            "ready": available and self.ready(),
            "runtime_available": available,
            "preferences": self.preferences.model_dump(),
            "voices": list(VOICES),
            "languages": sorted(LANGUAGES),
            "model_name": SUPERTONIC.title,
            "download_bytes": SUPERTONIC.size,
            "repo": SUPERTONIC.repo,
            "revision": SUPERTONIC.revision,
            "license": SUPERTONIC.license,
            "path": str(self.folder),
            "setup_job": self.store.get("job", self.setup_job_id) if self.setup_job_id else None,
        }

    def setup(self, *, force=False):
        with self.jobs.lock:
            status = self.status()
            if not status["runtime_available"]:
                raise UserError(
                    "The speech runtime is missing. Run Setup-Servus or update the desktop application."
                )
            if self.ready() and not force:
                return status
            if status["setup_job"] and status["setup_job"]["status"] in {"queued", "running"}:
                return status
            job = self.jobs.submit(
                "speaking-setup",
                "Getting the voices",
                self.install,
                lane="download",
                payload={"revision": SUPERTONIC.revision},
            )
            self.setup_job_id = job["id"]
            return self.status()

    def install(self, context):
        """Download and verify the voices. Runs inside a job."""
        SUPERTONIC.install(self.folder, self.downloader, context)
        return {"ready": True, "path": str(self.folder)}

    def remove(self):
        """Only called for a person's own click."""
        job = self.store.get("job", self.setup_job_id) if self.setup_job_id else None
        if job and job["status"] in {"queued", "running"}:
            raise UserError("This model is still being downloaded. Cancel the download first.")
        self.runtime.release()
        SUPERTONIC.remove(self.folder)
        return self.status()

    def configure(self, request):
        self.store.put("settings", {"id": SETTINGS, **request.model_dump()})
        self.preferences = request
        return self.status()

    def prepare(self, text, hint):
        """The text in parts that can be read one after the other, and its language."""
        text = self.text.readable(text[:MAX_CHARACTERS])
        if not any(char.isalnum() for char in text):
            raise UserError("There is nothing to read aloud in this text.")
        language = guess_language(text, hint)
        if language not in LANGUAGES:
            raise UserError("The voices cannot speak Chinese, Bengali or Urdu yet.")
        return self.text.split_text(text), language

    def _read(self, parts, language, voice, speed, check, progress=None):
        return self.runtime.say(
            self.folder,
            parts,
            voice=voice or self.preferences.voice,
            language=language,
            speed=speed or self.preferences.speed,
            threads=ResourceSettings(self.store).policy().threads(os.cpu_count() or 1),
            check=check,
            progress=progress,
        )

    def say(self, text, *, hint="en", part=0, voice=None, speed=None, cancel=None):
        """One part of a text as a sound, and how many parts there are. The app plays them in turn."""
        if not self.status()["ready"]:
            raise UserError("Get the voices on the Models page first.")
        cancel = cancel or threading.Event()

        def check():
            if cancel.is_set():
                raise Cancelled()

        parts, language = self.prepare(text, hint)
        if not 0 <= part < len(parts):
            raise UserError("This part of the text does not exist.")
        sound, rate = self._read([parts[part]], language, voice, speed, check)
        return self.text.encode(sound, rate, "wav"), len(parts)

    def save(self, text, name, context, *, hint="en", voice=None, speed=None, chat_id=None):
        """A text as an MP3 file. Gets the voices first when they are missing. Runs inside a job."""
        parts, language = self.prepare(text, hint)
        if not self.ready():
            self.install(context)
        sound, rate = self._read(
            parts,
            language,
            voice,
            speed,
            context.check,
            lambda number, total: context.update(5 + 90 * number / total, "Reading the text"),
        )
        content = self.text.encode(sound, rate, "mp3")
        name = name.strip() or "Recording"
        record = self.files.save(
            name if name.lower().endswith(".mp3") else name + ".mp3", content, origin="made", chat_id=chat_id
        )
        return {"file": record, "seconds": round(len(sound) / rate)}

    def save_later(self, request):
        """The same as its own job, for the button in the app."""
        return self.jobs.submit(
            "speech-file",
            "Making a sound file",
            lambda context: self.save(
                request.text,
                request.name,
                context,
                hint=request.language,
                voice=request.voice,
                speed=request.speed,
            ),
        )

    def close(self):
        self.runtime.close()
