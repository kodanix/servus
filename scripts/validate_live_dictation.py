"""Check live recognition with a synthetic WAV and already-installed weights; no microphone/downloads."""

import argparse
import json
import time
from pathlib import Path

from servus.modules.dictation.live import LiveDictation
from servus.modules.dictation.model import REVISION
from servus.modules.dictation.service import Dictation
from servus.modules.dictation.settings import SpeechSettings
from servus.runtime.dictation import DictationRuntime, decode_audio


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("wav", type=Path)
    parser.add_argument("--data-dir", type=Path, required=True)
    args = parser.parse_args()
    speech = Dictation.__new__(Dictation)
    speech.folder = args.data_dir.resolve() / "speech-models" / ("whisper-small-" + REVISION[:12])
    if not speech.ready():
        raise SystemExit("Install the pinned speech model through Settings before this check.")
    speech.preferences = SpeechSettings()
    speech.runtime = DictationRuntime()
    speech.live = LiveDictation(speech)
    audio = (decode_audio(args.wav.read_bytes()).clip(-1, 1) * 32767).astype("<i2").tobytes()
    results, pids = [], set()
    try:
        session = speech.live.start("")
        for sequence, offset in enumerate(range(0, len(audio), 96000)):
            started = time.monotonic()
            value = speech.live.append(session["id"], audio[offset : offset + 96000], sequence)
            pids.add(speech.runtime.process.pid)
            results.append({**value, "wall_seconds": round(time.monotonic() - started, 3)})
            print(json.dumps(results[-1], ensure_ascii=False), flush=True)
        final = speech.live.append(session["id"], b"", len(results), final=True)
        print(json.dumps({"final": final, "worker_processes": len(pids)}, ensure_ascii=False), flush=True)
        assert any(result["text"] for result in results), "Expected visible text before finalization"
        assert final["language"] == "en" and "dictation" in final["text"].lower(), final
        assert len(pids) == 1, "Expected one reusable speech worker"
    finally:
        speech.close()


if __name__ == "__main__":
    main()
