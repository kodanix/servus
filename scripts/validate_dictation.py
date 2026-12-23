"""Opt-in native speech check with a synthetic WAV; never accesses a microphone."""

import argparse
import json
import threading
import time
from pathlib import Path

from servus.infrastructure.huggingface.downloads import DownloadService
from servus.modules.dictation.service import Dictation
from servus.modules.dictation.settings import SpeechSettings
from servus.runtime.dictation import DictationRuntime


class Progress:
    def check(self):
        pass

    def update(self, percent, message):
        print(f"{percent:.0f}% {message}", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("wav", type=Path)
    parser.add_argument("--data-dir", type=Path, required=True)
    parser.add_argument("--repeat", type=int, default=1, choices=range(1, 4))
    args = parser.parse_args()
    speech = Dictation.__new__(Dictation)
    speech.root = args.data_dir.resolve() / "speech-models"
    speech.downloader = DownloadService()
    speech.preferences = SpeechSettings()
    if not speech.ready():
        speech.install(Progress())
    runtime = DictationRuntime()
    try:
        for index in range(args.repeat):
            started = time.monotonic()
            result = runtime.transcribe(speech.folder, args.wav.read_bytes(), threading.Event())
            print(
                json.dumps(
                    {
                        **result,
                        "run": index + 1,
                        "wall_seconds": round(time.monotonic() - started, 3),
                        "pid": runtime.process.pid if runtime.process else None,
                    },
                    ensure_ascii=False,
                ),
                flush=True,
            )
            if result["language"] != "en" or "dictation" not in result["text"].lower():
                raise SystemExit("Expected synthetic English speech was not recognized")
    finally:
        runtime.close()


if __name__ == "__main__":
    main()
