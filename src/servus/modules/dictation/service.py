"""Explicit speech setup and transient dictation; no microphone or chat access."""

import importlib.util

from servus.core.config import UserError
from servus.modules.dictation.formatting import COMMAND_HELP, format_transcript
from servus.modules.dictation.live import LiveDictation
from servus.modules.dictation.model import MAX_AUDIO_BYTES, MAX_AUDIO_SECONDS, MODELS
from servus.modules.dictation.settings import SpeechSettings


class Dictation:
    def __init__(self, store, jobs, downloader, runtime):
        self.store, self.jobs, self.downloader, self.runtime = store, jobs, downloader, runtime
        self.root = store.settings.data_dir / "speech-models"
        try:
            self.preferences = SpeechSettings.model_validate(
                {k: v for k, v in store.get("settings", "dictation").items() if k != "id"}
            )
        except UserError:
            self.preferences = SpeechSettings()
        self.runtime.configure(self.preferences.warm_seconds)
        self.live = LiveDictation(self)
        self.setup_job_id = next(
            (job["id"] for job in store.list("job") if job["kind"] == "dictation-setup"), None
        )
        self.jobs.retry_handlers["dictation-setup"] = lambda payload, token=None: self.setup(
            (payload or {}).get("model"), force=True
        )["setup_job"]

    @property
    def model(self):
        return MODELS[self.preferences.model]

    @property
    def folder(self):
        return self.folder_of(self.preferences.model)

    def folder_of(self, name):
        return self.root / MODELS[name].folder_name

    def ready(self, name=None):
        name = name or self.preferences.model
        return MODELS[name].ready(self.folder_of(name))

    def status(self):
        dependencies = all(importlib.util.find_spec(name) for name in ("faster_whisper", "av", "ctranslate2"))
        return {
            "preferences": self.preferences.model_dump(),
            "commands": COMMAND_HELP,
            "worker": self.runtime.status(),
            "ready": self.ready() and dependencies,
            "runtime_available": dependencies,
            "model_name": self.model.title,
            "download_bytes": self.model.size,
            "repo": self.model.repo,
            "revision": self.model.revision,
            "license": self.model.license,
            "path": str(self.folder),
            "max_seconds": MAX_AUDIO_SECONDS,
            "setup_job": self.store.get("job", self.setup_job_id) if self.setup_job_id else None,
            "models": [
                {
                    "id": name,
                    "title": model.title,
                    "size_bytes": model.size,
                    "ready": self.ready(name),
                    "chosen": name == self.preferences.model,
                }
                for name, model in MODELS.items()
            ],
        }

    def setup(self, name=None, *, force=False):
        """Get a model and use it from then on. Without a name: the one that is chosen."""
        name = name if name in MODELS else self.preferences.model
        with self.jobs.lock:
            if not self.status()["runtime_available"]:
                raise UserError(
                    "The speech runtime is missing. Run Setup-Servus or update the desktop application."
                )
            if self.ready(name) and not force:
                self.choose(name)
                return self.status()
            if self.setup_job_id and self.store.get("job", self.setup_job_id)["status"] in {
                "queued",
                "running",
            }:
                return self.status()
            job = self.jobs.submit(
                "dictation-setup",
                "Setting up local dictation",
                lambda context: self.install(context, name),
                lane="download",
                payload={"model": name, "revision": MODELS[name].revision},
            )
            self.setup_job_id = job["id"]
            return self.status()

    def install(self, context, name=None):
        """Download and verify a speech model, then use it. Runs inside a job."""
        name = name or self.preferences.model
        MODELS[name].install(self.folder_of(name), self.downloader, context)
        self.choose(name)
        return {"ready": True, "path": str(self.folder)}

    def choose(self, name):
        if name != self.preferences.model:
            self.configure(self.preferences.model_copy(update={"model": name}))

    def remove(self, name):
        """Only called for a person's own click."""
        if name not in MODELS:
            raise UserError("This speech model is not known.")
        with self.jobs.lock:
            job = self.store.get("job", self.setup_job_id) if self.setup_job_id else None
            if job and job["status"] in {"queued", "running"} and job["payload"].get("model") == name:
                raise UserError("This model is still being downloaded. Cancel the download first.")
            self.runtime.release()
            MODELS[name].remove(self.folder_of(name))
            left = next((other for other in MODELS if self.ready(other)), None)
            if name == self.preferences.model and left:
                self.choose(left)
        return self.status()

    def configure(self, request):
        self.store.put("settings", {"id": "dictation", **request.model_dump()})
        self.preferences = request
        self.runtime.configure(request.warm_seconds)
        return self.status()

    def transcribe(self, data, cancel, context=""):
        if not data or len(data) > MAX_AUDIO_BYTES:
            raise UserError("Record audio up to 16 MiB and two minutes long.")
        if not self.status()["ready"]:
            raise UserError("Set up the speech model in Settings > Voice dictation first.")
        return format_transcript(
            self.runtime.transcribe(self.folder, data, cancel, self.options(context)), self.preferences
        )

    def transcribe_file(self, path, context):
        """Everything that is said in a recording of any length, piece by piece."""
        if not self.ready():
            self.install(context)
        options = {**self.options(""), "pcm": True, "keep_warm": True, "wait": True}
        texts, language = [], None
        for piece, share in self.runtime.pieces(path):
            context.update(share * 100, "Writing down what is said")
            heard = self.runtime.transcribe(self.folder, piece, context.cancel, options)
            language = language or heard["language"]
            texts.append(heard["text"])
        # A new paragraph every few minutes keeps long recordings readable.
        said = [" ".join(filter(None, texts[start : start + 6])) for start in range(0, len(texts), 6)]
        return {"text": "\n\n".join(filter(None, said)), "language": language}

    def options(self, context):
        import os

        from servus.infrastructure.persistence.resource_settings import ResourceSettings

        values = {
            "cpu_threads": ResourceSettings(self.store).policy().threads(os.cpu_count() or 1),
            "hotwords": self.preferences.hotwords,
            "context": context[-500:] if self.preferences.use_draft_context else "",
        }
        if self.preferences.corrections_enabled:
            values["hotwords"] = ", ".join(
                filter(
                    None, [values["hotwords"], *(item.replacement for item in self.preferences.corrections)]
                )
            )[:1000]
        return values

    def close(self):
        self.live.close()
        self.runtime.close()
