"""Cancelable CPU speech worker with an optional bounded idle warm period."""

import io
import itertools
import multiprocessing
import os
import threading
import time

from servus.core.config import Cancelled, UserError
from servus.modules.dictation.model import MAX_AUDIO_SECONDS

SAMPLE_RATE = 16000


def decode_audio(data):
    import av
    import numpy as np

    chunks, count = [], 0
    resampler = av.AudioResampler(format="fltp", layout="mono", rate=SAMPLE_RATE)
    try:
        with av.open(io.BytesIO(data), mode="r", options={"protocol_whitelist": "pipe"}) as audio:
            if not audio.streams.audio:
                raise UserError("The recording contains no audio track.")
            for frame in audio.decode(audio=0):
                frame.pts = None
                for output in resampler.resample(frame):
                    values = output.to_ndarray().reshape(-1)
                    count += values.size
                    if count > SAMPLE_RATE * MAX_AUDIO_SECONDS:
                        raise UserError("Record up to two minutes at a time.")
                    chunks.append(values)
            for output in resampler.resample(None):
                chunks.append(output.to_ndarray().reshape(-1))
        if not chunks:
            raise UserError("The recording is empty. Check your microphone and try again.")
        waveform = np.concatenate(chunks)
        if waveform.size > SAMPLE_RATE * MAX_AUDIO_SECONDS:
            raise UserError("Record up to two minutes at a time.")
        return waveform
    except UserError:
        raise
    except Exception as exc:
        raise UserError(
            "This audio could not be read. Record again using a supported microphone/browser."
        ) from exc


def audio_pieces(path, seconds=28):
    """A recording as short pieces of 16 kHz sound, each with how far it reaches from 0 to 1.

    Each piece ends where it is quietest, so no word is cut in two.
    """
    import av
    import numpy as np

    resampler = av.AudioResampler(format="s16", layout="mono", rate=SAMPLE_RATE)
    limit, tenth = SAMPLE_RATE * seconds, SAMPLE_RATE // 10
    waiting, done = np.zeros(0, dtype="<i2"), 0
    try:
        with av.open(str(path), mode="r", options={"protocol_whitelist": "file"}) as audio:
            if not audio.streams.audio:
                raise UserError("The recording contains no audio track.")
            total = max(1, int((audio.duration or 0) / 1_000_000 * SAMPLE_RATE))
            for frame in itertools.chain(audio.decode(audio=0), [None]):
                if frame is not None:
                    frame.pts = None
                fresh = [output.to_ndarray().reshape(-1) for output in resampler.resample(frame)]
                waiting = np.concatenate([waiting, *fresh])
                while len(waiting) > limit:
                    tail = np.abs(waiting[limit - 60 * tenth : limit].astype(np.int32)).reshape(-1, tenth)
                    cut = limit - 60 * tenth + (int(tail.sum(axis=1).argmin()) + 1) * tenth
                    done += cut
                    yield waiting[:cut].tobytes(), min(1, done / total)
                    waiting = waiting[cut:]
        if len(waiting) > tenth:
            yield waiting.tobytes(), 1
    except UserError:
        raise
    except Exception as exc:
        raise UserError("This recording could not be read. It may be damaged.") from exc


def load_speech_model(model_path, cpu_threads=None):
    from faster_whisper import WhisperModel

    return WhisperModel(
        model_path,
        device="cpu",
        compute_type="int8",
        cpu_threads=min(4, cpu_threads or max(1, (os.cpu_count() or 2) - 1)),
        num_workers=1,
        local_files_only=True,
    )


def transcribe_audio(model_path, data, *, model=None, options=None):
    options = options or {}
    if options.get("pcm"):
        import numpy as np

        if len(data) % 2 or len(data) > 30 * SAMPLE_RATE * 2:
            raise UserError("Live audio exceeds the bounded recognition window.")
        audio = np.frombuffer(data, dtype="<i2").astype(np.float32) / 32768
    else:
        audio = decode_audio(data)
    model = model or load_speech_model(model_path)
    segments, info = model.transcribe(
        audio,
        language=None,
        multilingual=True,
        hotwords=options.get("hotwords") or None,
        initial_prompt=options.get("context") or None,
        task="transcribe",
        beam_size=3,
        temperature=0,
        vad_filter=True,
        vad_parameters={"min_silence_duration_ms": 500},
        condition_on_previous_text=False,
        max_new_tokens=256,
        word_timestamps=bool(options.get("word_timestamps")),
    )
    text, words = [], []
    for segment in segments:
        text.append(segment.text.strip())
        if options.get("word_timestamps"):
            words.extend(
                {"start": word.start, "end": word.end, "word": word.word} for word in segment.words or []
            )
    text = " ".join(text).strip()
    if len(text) > 20000:
        raise UserError("The transcript is too long. Record a shorter message.")
    return {
        "text": text,
        "language": info.language if text else None,
        "language_probability": round(info.language_probability, 3) if text else None,
        "seconds": round(len(audio) / SAMPLE_RATE, 2),
        **({"words": words} if options.get("word_timestamps") else {}),
    }


def speech_worker(pipe, model_path):
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
    model = None
    threads = None
    try:
        while True:
            request = pipe.recv()
            if request is None:
                return
            try:
                requested_threads = max(1, min(4, int(request["options"].get("cpu_threads", 4))))
                if model is None or threads != requested_threads:
                    model = None
                    model = load_speech_model(model_path, requested_threads)
                    threads = requested_threads
                result = transcribe_audio(
                    model_path, request["data"], model=model, options=request["options"]
                )
                pipe.send(("result", result))
                del result
            except Exception as exc:
                pipe.send(
                    (
                        "error",
                        str(exc)
                        if isinstance(exc, UserError)
                        else "Dictation failed. Try a shorter recording or repair the speech model in Settings.",
                    )
                )
            finally:
                del request
    except (EOFError, BrokenPipeError):
        pass
    finally:
        pipe.close()


class DictationRuntime:
    def __init__(self, target=speech_worker, timeout=300, warm_seconds=60):
        self.target, self.timeout = target, timeout
        self.warm_seconds = warm_seconds
        self.lock = threading.Lock()
        self.closed = threading.Event()
        self.process = self.pipe = None
        self.model_path = None
        self.last_used = 0
        self.live_idle_seconds = 0
        self.busy = False
        self.releasing = False
        self.reaper = threading.Thread(target=self._reap, name="Servus-speech-idle", daemon=True)
        self.reaper.start()

    def configure(self, warm_seconds):
        self.warm_seconds = max(0, min(300, warm_seconds))

    @staticmethod
    def pieces(path):
        return audio_pieces(path)

    def release(self):
        """Let go of the model files, so that they can be removed."""
        if not self.lock.acquire(timeout=7):
            raise UserError("Another dictation is being transcribed. Wait for it to finish.")
        try:
            self._stop(graceful=True)
        finally:
            self.lock.release()

    def status(self):
        return {
            "warm": self.process is not None and not self.busy,
            "busy": self.busy,
            "warm_seconds": self.warm_seconds,
        }

    def _stop(self, *, graceful=False):
        process, self.process = self.process, None
        pipe, self.pipe = self.pipe, None
        self.model_path = None
        if process and process.pid:
            if graceful and process.is_alive() and pipe:
                try:
                    pipe.send(None)
                    process.join(2)
                except (EOFError, BrokenPipeError, OSError):
                    pass
            if process.is_alive():
                process.terminate()
                process.join(2)
            if process.is_alive():
                process.kill()
                process.join(2)
            process.close()
        if pipe:
            pipe.close()

    def _reap(self):
        while not self.closed.wait(0.5):
            if self.lock.acquire(blocking=False):
                self.releasing = True
                try:
                    if self.process and time.monotonic() - self.last_used >= max(
                        self.warm_seconds, self.live_idle_seconds
                    ):
                        self._stop(graceful=True)
                finally:
                    self.releasing = False
                    self.lock.release()

    def transcribe(self, model_path, data, cancel, options=None):
        acquired = self.lock.acquire(blocking=False)
        if not acquired and self.releasing:
            # Idle cleanup owns the same lock; wait for it rather than reporting
            # a second recording while the old process is being released.
            acquired = self.lock.acquire(timeout=7)
        while not acquired and (options or {}).get("wait") and not cancel.is_set():
            # A long recording lets somebody who talks right now go first.
            acquired = self.lock.acquire(timeout=0.5)
        if not acquired and cancel.is_set():
            raise Cancelled()
        if not acquired:
            raise UserError("Another dictation is being transcribed. Wait for it to finish.")
        self.busy = True
        succeeded = False
        try:
            if self.closed.is_set() or cancel.is_set():
                raise Cancelled()
            if self.process and (not self.process.is_alive() or self.model_path != str(model_path)):
                self._stop(graceful=True)
            if not self.process:
                mp = multiprocessing.get_context("spawn")
                self.pipe, child = mp.Pipe(duplex=True)
                self.process = mp.Process(
                    target=self.target, args=(child, str(model_path)), name="Servus-dictation", daemon=True
                )
                try:
                    self.process.start()
                finally:
                    child.close()
                self.model_path = str(model_path)
            self.pipe.send({"data": data, "options": options or {}})
            started = time.monotonic()
            while True:
                if cancel.is_set() or self.closed.is_set():
                    raise Cancelled()
                if time.monotonic() - started > self.timeout:
                    raise UserError(
                        "Dictation took too long. Try a shorter recording or close other busy apps."
                    )
                if self.pipe.poll(0.1):
                    kind, result = self.pipe.recv()
                    if kind == "error":
                        raise UserError(result)
                    succeeded = True
                    return result
                if not self.process.is_alive():
                    raise UserError("The speech worker stopped. Your existing draft is unchanged; try again.")
        except (EOFError, BrokenPipeError) as exc:
            raise UserError("The speech worker stopped. Try recording again.") from exc
        finally:
            self.last_used = time.monotonic()
            self.live_idle_seconds = 10 if (options or {}).get("keep_warm") else 0
            if not succeeded or (not self.warm_seconds and not (options or {}).get("keep_warm")):
                self._stop(graceful=succeeded)
            self.busy = False
            self.lock.release()

    def close(self):
        self.closed.set()
        with self.lock:
            self._stop(graceful=True)
        self.reaper.join(2)
