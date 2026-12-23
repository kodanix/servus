"""Local text to speech with the Supertonic 3 voices. Runs on the processor; nothing leaves the computer.

The order of the four networks follows the reference code of https://github.com/supertone-inc/supertonic
(MIT License, Copyright (c) 2025 Supertone Inc.).
"""

import json
import re
import threading
import time
from pathlib import Path
from unicodedata import normalize

from servus.core.config import Cancelled, UserError
from servus.modules.speaking.language import LANGUAGES

STEPS = 8
PART_LENGTH = 280
PAUSE_SECONDS = 0.28
IDLE_SECONDS = 90
REPLACEMENTS = str.maketrans(
    {
        "–": "-", "‑": "-", "—": "-", "¯": " ", "_": " ", "“": '"', "”": '"', "„": '"', "‘": "'",
        "’": "'", "´": "'", "`": "'", "[": " ", "]": " ", "|": " ", "/": " ", "#": " ", "→": " ",
        "←": " ", "*": " ", "~": " ", "<": " ", ">": " ", "©": " ", "\\": " ",
    }
)  # fmt: skip
# Emoji and other pictures have no sound.
PICTURES = re.compile("[\U0001f000-\U0001faff\u2600-\u27bf\ufe0f\u200d]+")
SENTENCE_END = re.compile(r"(?<=[.!?…。！？।؟])\s+|\n+")


def readable(text):
    """What a person would read out of an answer: no Markdown marks, link addresses, code or pictures."""
    text = re.sub(r"```.*?(?:```|\Z)", " ", text, flags=re.S)
    text = re.sub(r"!\[[^\]]*\]\([^)]*\)", " ", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"https?://\S+", " ", text)
    text = re.sub(r"(?m)^\s*\|?[\s:|-]{3,}\|?\s*$", " ", text)
    text = re.sub(r"(?m)^\s*(?:#{1,6}|[-*+>]|\d+[.)])\s+", "", text)
    text = re.sub(r"\s*\|\s*", ", ", text)
    text = PICTURES.sub(" ", text).translate(REPLACEMENTS)
    text = re.sub(r"[ \t]+([.,;:!?…])", r"\1", text)
    # Every line is a thought of its own, so it ends with a pause.
    lines = (re.sub(r"\s+", " ", line).strip(" ,") for line in text.splitlines())
    return "\n".join(line if line[-1] in ".!?…:;。！？।؟" else line + "." for line in lines if line)


def split_text(text, length=PART_LENGTH):
    """Whole sentences up to the length the voices read reliably."""
    parts, current = [], ""
    for sentence in filter(None, (piece.strip() for piece in SENTENCE_END.split(text))):
        while len(sentence) > length:
            cut = max(sentence.rfind(mark, 0, length) for mark in (", ", "; ", ": ", " "))
            cut = cut + 1 if cut > length // 3 else length
            if current:
                parts.append(current)
                current = ""
            parts.append(sentence[:cut].strip())
            sentence = sentence[cut:].strip()
        if current and len(current) + len(sentence) + 1 > length:
            parts.append(current)
            current = sentence
        else:
            current = f"{current} {sentence}".strip()
    return [*parts, current] if current else parts


class Voices:
    """The four networks, loaded once."""

    def __init__(self, folder, threads):
        import onnxruntime

        options = onnxruntime.SessionOptions()
        options.intra_op_num_threads = threads
        folder = Path(folder)
        config = json.loads((folder / "onnx/tts.json").read_text(encoding="utf-8"))
        self.rate = config["ae"]["sample_rate"]
        self.block = config["ae"]["base_chunk_size"] * config["ttl"]["chunk_compress_factor"]
        self.channels = config["ttl"]["latent_dim"] * config["ttl"]["chunk_compress_factor"]
        self.index = json.loads((folder / "onnx/unicode_indexer.json").read_text(encoding="utf-8"))
        self.folder, self.styles = folder, {}
        self.duration, self.encoder, self.estimator, self.vocoder = (
            onnxruntime.InferenceSession(
                str(folder / "onnx" / f"{name}.onnx"), options, providers=["CPUExecutionProvider"]
            )
            for name in ("duration_predictor", "text_encoder", "vector_estimator", "vocoder")
        )

    def style(self, voice):
        import numpy as np

        if voice not in self.styles:
            data = json.loads((self.folder / "voice_styles" / f"{voice}.json").read_text(encoding="utf-8"))
            self.styles[voice] = tuple(
                np.array(data[key]["data"], dtype=np.float32).reshape(data[key]["dims"])
                for key in ("style_ttl", "style_dp")
            )
        return self.styles[voice]

    def say(self, text, voice, language, speed):
        """One part of the text as samples between -1 and 1."""
        import numpy as np

        known = [
            self.index[ord(char)]
            for char in normalize("NFKD", text)
            if ord(char) < len(self.index) and self.index[ord(char)] >= 0
        ]
        if not known:
            return np.zeros(0, dtype=np.float32)
        language = language if language in LANGUAGES else "na"
        tag = [[self.index[ord(char)] for char in mark] for mark in (f"<{language}>", f"</{language}>")]
        ids = np.array([[*tag[0], *known, *tag[1]]], dtype=np.int64)
        mask = np.ones((1, 1, ids.shape[1]), dtype=np.float32)
        sound, rhythm = self.style(voice)
        seconds = self.duration.run(None, {"text_ids": ids, "style_dp": rhythm, "text_mask": mask})[0] / speed
        meaning = self.encoder.run(None, {"text_ids": ids, "style_ttl": sound, "text_mask": mask})[0]
        samples = int(seconds[0] * self.rate)
        length = max(1, -(-samples // self.block))
        # The same text always sounds the same.
        noise = np.random.default_rng(len(known)).standard_normal((1, self.channels, length))
        latent = noise.astype(np.float32)
        whole = np.ones((1, 1, length), dtype=np.float32)
        for step in range(STEPS):
            latent = self.estimator.run(
                None,
                {
                    "noisy_latent": latent,
                    "text_emb": meaning,
                    "style_ttl": sound,
                    "text_mask": mask,
                    "latent_mask": whole,
                    "current_step": np.array([step], dtype=np.float32),
                    "total_step": np.array([STEPS], dtype=np.float32),
                },
            )[0]
        return self.vocoder.run(None, {"latent": latent})[0].reshape(-1)[:samples]


class SpeechRuntime:
    """Loads the voices when something is read and lets the memory go after a while."""

    def __init__(self, load=Voices, idle_seconds=IDLE_SECONDS):
        self.load, self.idle_seconds = load, idle_seconds
        self.lock = threading.Lock()
        self.voices = self.folder = self.timer = None
        self.last_used = 0.0

    def say(self, folder, parts, *, voice, language, speed, threads, check=lambda: None, progress=None):
        """All parts, one after the other. Returns the samples and how many there are per second."""
        import numpy as np

        with self.lock:
            check()
            if self.voices is None or self.folder != folder:
                self.voices = None
                try:
                    self.voices, self.folder = self.load(folder, threads), folder
                except Exception as exc:
                    raise UserError(
                        "The voices could not be opened. Remove them on the Models page and download them again."
                    ) from exc
            voices, sound = self.voices, []
            try:
                for number, part in enumerate(parts):
                    check()
                    if progress:
                        progress(number, len(parts))
                    if number:
                        sound.append(np.zeros(int(voices.rate * PAUSE_SECONDS), dtype=np.float32))
                    sound.append(voices.say(part, voice, language, speed))
            except (Cancelled, UserError):
                raise
            except Exception as exc:
                raise UserError("This text could not be read aloud. Try a shorter text.") from exc
            finally:
                self.last_used = time.monotonic()
                self._later()
            return np.concatenate(sound) if sound else np.zeros(0, dtype=np.float32), voices.rate

    def _later(self):
        if self.timer:
            self.timer.cancel()
        self.timer = threading.Timer(self.idle_seconds, self._release)
        self.timer.daemon = True
        self.timer.start()

    def _release(self):
        with self.lock:
            if time.monotonic() - self.last_used >= self.idle_seconds:
                self.voices = None

    def release(self):
        """Let go of the model files, so that they can be removed."""
        if self.timer:
            self.timer.cancel()
        with self.lock:
            self.voices = None

    close = release


def encode(samples, rate, kind="wav"):
    """The samples as a WAV or MP3 file."""
    import io

    import av
    import numpy as np

    if not len(samples):
        raise UserError("There is nothing to read aloud in this text.")
    values = (np.clip(samples, -1, 1) * 32767).astype("<i2").reshape(1, -1)
    target = io.BytesIO()
    with av.open(target, mode="w", format=kind) as audio:
        stream = audio.add_stream("mp3" if kind == "mp3" else "pcm_s16le", rate=rate)
        stream.layout = "mono"
        if kind == "mp3":
            stream.bit_rate = 128000
        resampler = av.AudioResampler(format=stream.format, layout="mono", rate=rate)
        frame = av.AudioFrame.from_ndarray(values, format="s16", layout="mono")
        frame.sample_rate = rate
        frames = [*resampler.resample(frame), *resampler.resample(None)]
        size = stream.codec_context.frame_size
        if size:
            fifo = av.AudioFifo()
            for item in frames:
                item.pts = None
                fifo.write(item)
            frames = [*fifo.read_many(size), *filter(None, [fifo.read(partial=True)])]
        for item in frames:
            item.pts = None
            audio.mux(stream.encode(item))
        audio.mux(stream.encode(None))
    return target.getvalue()
