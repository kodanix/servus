"""Explicit speech setup and transient dictation; no microphone or chat access."""

import hashlib
import importlib.util
import json

from servus.core.config import UserError
from servus.infrastructure.filesystem.atomic import write_json
from servus.modules.dictation.formatting import COMMAND_HELP, format_transcript
from servus.modules.dictation.live import LiveDictation
from servus.modules.dictation.model import FILES, MAX_AUDIO_BYTES, MAX_AUDIO_SECONDS, REPO, REVISION
from servus.modules.dictation.settings import SpeechSettings


class Dictation:
    def __init__(self, store, jobs, downloader, runtime):
        self.store, self.jobs, self.downloader, self.runtime = store, jobs, downloader, runtime
        self.folder = store.settings.data_dir / "speech-models" / ("whisper-small-" + REVISION[:12])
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
        self.jobs.retry_handlers["dictation-setup"] = lambda payload, token=None: self.setup(force=True)[
            "setup_job"
        ]

    def ready(self):
        try:
            marker = json.loads((self.folder / "verified.json").read_text())
            return marker.get("revision") == REVISION and all(
                (self.folder / name).stat().st_size == size for name, (size, _) in FILES.items()
            )
        except (OSError, ValueError):
            return False

    def status(self):
        dependencies = all(importlib.util.find_spec(name) for name in ("faster_whisper", "av", "ctranslate2"))
        return {
            "preferences": self.preferences.model_dump(),
            "commands": COMMAND_HELP,
            "worker": self.runtime.status(),
            "ready": self.ready() and dependencies,
            "runtime_available": dependencies,
            "model_name": "Whisper Small · multilingual",
            "download_bytes": sum(size for size, _ in FILES.values()),
            "repo": REPO,
            "revision": REVISION,
            "license": "MIT",
            "path": str(self.folder),
            "max_seconds": MAX_AUDIO_SECONDS,
            "setup_job": self.store.get("job", self.setup_job_id) if self.setup_job_id else None,
        }

    def setup(self, *, force=False):
        with self.jobs.lock:
            if not self.status()["runtime_available"]:
                raise UserError(
                    "The speech runtime is missing. Run Setup-Servus or update the desktop application."
                )
            if self.ready() and not force:
                return self.status()
            if self.setup_job_id and self.store.get("job", self.setup_job_id)["status"] in {
                "queued",
                "running",
            }:
                return self.status()
            job = self.jobs.submit(
                "dictation-setup",
                "Setting up local dictation",
                self.install,
                lane="download",
                payload={"revision": REVISION},
            )
            self.setup_job_id = job["id"]
            return self.status()

    def install(self, context):
        """Download and verify the speech model. Runs inside a job."""
        self.folder.mkdir(parents=True, exist_ok=True)
        self.downloader.download(
            REPO, REVISION, list(FILES), {n: v[0] for n, v in FILES.items()}, self.folder, False, context
        )
        context.update(95, "Verifying speech model")
        for name, (_, expected) in FILES.items():
            digest = hashlib.sha256()
            with (self.folder / name).open("rb") as source:
                while chunk := source.read(1024 * 1024):
                    context.check()
                    digest.update(chunk)
            if digest.hexdigest() != expected:
                (self.folder / name).unlink()
                raise UserError("A speech-model file failed verification. Retry setup to download it again.")
        context.check()
        write_json(self.folder / "verified.json", {"repo": REPO, "revision": REVISION, "files": list(FILES)})
        return {"ready": True, "path": str(self.folder)}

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
