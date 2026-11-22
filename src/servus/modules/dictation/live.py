"""Transient, ordered PCM sessions with bounded rolling recognition and stable prefixes."""

import hashlib
import re
import secrets
import threading
import time
from dataclasses import dataclass, field

from servus.core.config import Cancelled, UserError
from servus.modules.dictation.formatting import format_transcript
from servus.modules.dictation.model import MAX_AUDIO_SECONDS

BYTES_PER_SECOND = 32000
MAX_CHUNK_BYTES = 6 * BYTES_PER_SECOND
WINDOW_SECONDS = 24


def normalized(word):
    return re.sub(r"[^\w]+", "", word.casefold())


def joined(words):
    return "".join(word["word"] for word in words).strip()


@dataclass
class Session:
    context: str
    audio: bytearray = field(default_factory=bytearray)
    cancel: threading.Event = field(default_factory=threading.Event)
    lock: threading.Lock = field(default_factory=threading.Lock)
    previous: list = field(default_factory=list)
    committed: list = field(default_factory=list)
    offset: float = 0
    total_bytes: int = 0
    next_sequence: int = 0
    touched: float = field(default_factory=time.monotonic)
    last_digest: str = ""
    last_result: dict | None = None
    final: bool = False


class LiveDictation:
    def __init__(self, speech):
        self.speech = speech
        self.sessions = {}
        self.lock = threading.Lock()
        self.closed = threading.Event()
        self.reaper = threading.Thread(target=self._reap, name="Servus-live-dictation", daemon=True)
        self.reaper.start()

    def _reap(self):
        while not self.closed.wait(5):
            with self.lock:
                for key, session in list(self.sessions.items()):
                    if time.monotonic() - session.touched > (30 if session.final else 180):
                        session.cancel.set()
                        del self.sessions[key]

    def start(self, context):
        if not self.speech.ready():
            raise UserError("Set up the speech model in Settings > Voice dictation first.")
        with self.lock:
            if self.closed.is_set():
                raise Cancelled()
            if any(not session.final for session in self.sessions.values()):
                raise UserError("Live dictation is already active in another window. Stop it there first.")
            for key, session in list(self.sessions.items()):
                session.cancel.set()
                del self.sessions[key]
            key = secrets.token_urlsafe(24)
            self.sessions[key] = Session(context=context[-500:])
        return {
            "id": key,
            "sample_rate": 16000,
            "max_seconds": MAX_AUDIO_SECONDS,
            "max_chunk_bytes": MAX_CHUNK_BYTES,
        }

    def cancel(self, key):
        with self.lock:
            session = self.sessions.pop(key, None)
            if session:
                session.cancel.set()
        return {"cancelled": True}

    def append(self, key, data, sequence, *, final=False):
        with self.lock:
            session = self.sessions.get(key)
        if not session or session.cancel.is_set():
            raise UserError("This dictation session has ended. Click the microphone to start again.")
        if len(data) % 2 or len(data) > MAX_CHUNK_BYTES:
            raise UserError("Send mono 16 kHz PCM audio in chunks of at most six seconds.")
        digest = hashlib.sha256(data + bytes([final])).hexdigest()
        if not session.lock.acquire(blocking=False):
            raise UserError("A dictation update is still running. Wait for it to finish.")
        try:
            if sequence == session.next_sequence - 1 and digest == session.last_digest:
                return session.last_result
            if sequence != session.next_sequence or session.final:
                raise UserError("Dictation chunks arrived out of order. Start recording again.")
            if session.total_bytes + len(data) > MAX_AUDIO_SECONDS * BYTES_PER_SECOND:
                raise UserError("Dictate up to two minutes at a time.")
            session.touched = time.monotonic()
            session.audio.extend(data)
            session.total_bytes += len(data)
            # Consume an ordered chunk once. If inference fails the session is ended;
            # ambiguous retries cannot append the same audio twice.
            result = format_transcript(self._recognize(session, final), self.speech.preferences)
            session.next_sequence += 1
            session.last_digest, session.last_result = digest, result
            session.final = final
            session.touched = time.monotonic()
            return result
        except Exception:
            self.cancel(key)
            raise
        finally:
            session.lock.release()

    def _recognize(self, session, final):
        if session.cancel.is_set():
            raise Cancelled()
        options = self.speech.options(session.context)
        options.update(pcm=True, word_timestamps=True, keep_warm=not final)
        result = (
            self.speech.runtime.transcribe(self.speech.folder, bytes(session.audio), session.cancel, options)
            if session.audio
            else {}
        )
        if session.cancel.is_set():
            raise Cancelled()
        end = session.committed[-1]["end"] if session.committed else -1
        incoming = [
            {**word, "start": word["start"] + session.offset, "end": word["end"] + session.offset}
            for word in result.get("words", [])
            if word["end"] + session.offset > end + 0.02
        ]
        # Word boundaries may shift slightly after more speech arrives. Remove a
        # short timestamp-overlapping suffix, never matching old text arbitrarily.
        for count in range(min(4, len(incoming), len(session.committed)), 0, -1):
            if incoming[0]["start"] <= end + 0.1 and [normalized(w["word"]) for w in incoming[:count]] == [
                normalized(w["word"]) for w in session.committed[-count:]
            ]:
                incoming = incoming[count:]
                break
        agreement = 0
        for previous, current in zip(session.previous, incoming, strict=False):
            if normalized(previous["word"]) != normalized(current["word"]):
                break
            agreement += 1
        force = len(session.audio) >= WINDOW_SECONDS * BYTES_PER_SECOND
        committed_count = len(incoming) if final or force else agreement
        session.committed.extend(incoming[:committed_count])
        session.previous = incoming[committed_count:]
        if len(joined(session.committed)) + len(joined(session.previous)) > 20000:
            raise UserError("The transcript is too long. Start a new draft.")
        if force or final:
            session.offset += len(session.audio) / BYTES_PER_SECOND
            session.audio.clear()
            session.previous = []
        elif session.committed and len(session.audio) > 8 * BYTES_PER_SECOND:
            # Retain half a second around the stable boundary for word alignment.
            trim = max(0, int((session.committed[-1]["end"] - session.offset - 0.5) * 16000)) * 2
            trim = min(trim, len(session.audio))
            del session.audio[:trim]
            session.offset += trim / BYTES_PER_SECOND
        return {
            "text": joined(session.committed + session.previous),
            "committed_text": joined(session.committed),
            "partial_text": joined(session.previous),
            "final": final,
            "language": result.get("language"),
            "language_probability": result.get("language_probability"),
            "seconds": round(session.total_bytes / BYTES_PER_SECOND, 2),
        }

    def close(self):
        self.closed.set()
        with self.lock:
            for session in self.sessions.values():
                session.cancel.set()
            self.sessions.clear()
        self.reaper.join(2)
