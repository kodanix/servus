"""Bounded, public Hugging Face metadata requests. Never execute repository code."""

import requests

from servus.core.config import UserError
from servus.infrastructure.huggingface.source import parse_source

TASKS = {
    "text-generation": "Text & chat",
    "text-to-image": "Image generation",
    "text-to-speech": "Text to speech",
    "automatic-speech-recognition": "Speech to text",
    "sentence-similarity": "Embeddings",
    "image-text-to-text": "Vision & chat",
    "text-to-video": "Video generation",
    "image-classification": "Image classification",
    "translation": "Translation",
    "summarization": "Summarization",
}

SEEDS = [
    ("bartowski/mlabonne_Qwen3-0.6B-abliterated-GGUF", "text-generation"),
    ("bartowski/mlabonne_Qwen3-1.7B-abliterated-GGUF", "text-generation"),
    ("bartowski/mlabonne_Qwen3-4B-abliterated-GGUF", "text-generation"),
    ("bartowski/mlabonne_Qwen3-8B-abliterated-GGUF", "text-generation"),
    ("bartowski/mlabonne_Qwen3-14B-abliterated-GGUF", "text-generation"),
    ("stabilityai/stable-diffusion-xl-base-1.0", "text-to-image"),
    ("SG161222/RealVisXL_V5.0", "text-to-image"),
    ("RunDiffusion/Juggernaut-XL-v9", "text-to-image"),
    ("Lykon/dreamshaper-xl-1-0", "text-to-image"),
    ("Lykon/dreamshaper-8", "text-to-image"),
    ("Lykon/AbsoluteReality", "text-to-image"),
    ("segmind/SSD-1B", "text-to-image"),
    ("black-forest-labs/FLUX.1-schnell", "text-to-image"),
    ("Supertone/supertonic-3", "text-to-speech"),
    ("hexgrad/Kokoro-82M", "text-to-speech"),
    ("ResembleAI/chatterbox", "text-to-speech"),
    ("microsoft/speecht5_tts", "text-to-speech"),
    ("Systran/faster-whisper-base", "automatic-speech-recognition"),
    ("Systran/faster-whisper-small", "automatic-speech-recognition"),
    ("dropbox-dash/faster-whisper-large-v3-turbo", "automatic-speech-recognition"),
    ("openai/whisper-small", "automatic-speech-recognition"),
    ("sentence-transformers/all-MiniLM-L6-v2", "sentence-similarity"),
    ("Qwen/Qwen2.5-VL-3B-Instruct", "image-text-to-text"),
    ("Wan-AI/Wan2.1-T2V-1.3B", "text-to-video"),
]


class HubCatalog:
    def get(self, path, params=None):
        try:
            with requests.get(
                "https://huggingface.co/api/models" + path,
                params=params,
                timeout=(5, 20),
                stream=True,
                headers={"Accept": "application/json", "User-Agent": "Servus-model-catalog"},
            ) as response:
                response.raise_for_status()
                body = bytearray()
                for chunk in response.iter_content(65536):
                    body.extend(chunk)
                    if len(body) > 8 * 1024 * 1024:
                        raise UserError("The model metadata response is too large.")
                import json

                return json.loads(body)
        except (requests.RequestException, ValueError) as exc:
            raise UserError(
                "Hugging Face metadata is unavailable. Cached models remain available; try refreshing later."
            ) from exc

    def inspect(self, repo):
        repo, _, _ = parse_source(repo)
        result = self.get("/" + repo, {"blobs": "true"})
        if not isinstance(result, dict) or result.get("id") != repo:
            raise UserError("The model repository returned unexpected metadata.")
        return result

    def search(self, query, task, limit):
        params = {"search": query, "sort": "downloads", "direction": -1, "limit": limit}
        if task:
            params["filter"] = task
        result = self.get("", params)
        if not isinstance(result, list):
            raise UserError("The model search returned unexpected metadata.")
        return [item["id"] for item in result if isinstance(item, dict) and isinstance(item.get("id"), str)][
            :limit
        ]
