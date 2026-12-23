import hashlib
import math
from pathlib import PurePosixPath
from types import SimpleNamespace

from servus.core.identity import now
from servus.modules.dictation.model import MODELS
from servus.modules.models.catalog.provider import TASKS
from servus.modules.models.gguf import variants
from servus.modules.models.image_imports import PIPELINES, select_files
from servus.modules.models.text_imports import ASSETS, SUPPORTED_FAMILIES
from servus.modules.speaking.model import SUPERTONIC

# The speech models Servus can run, by where they come from.
VOICES = {SUPERTONIC.repo: SUPERTONIC}
LISTENERS = {model.repo: name for name, model in MODELS.items()}


def key(repo):
    return hashlib.sha256(repo.encode()).hexdigest()[:24]


def evaluations(data):
    """Keep benchmark identity and native units; never combine unrelated quality tests."""
    card = data.get("cardData") if isinstance(data.get("cardData"), dict) else {}
    index = data.get("model-index") or card.get("model-index") or []
    if not isinstance(index, list):
        return []
    values = []
    for model in index[:20]:
        results = model.get("results") if isinstance(model, dict) else None
        for result in results[:50] if isinstance(results, list) else []:
            if not isinstance(result, dict):
                continue
            dataset = result.get("dataset") or {}
            if not isinstance(dataset, dict):
                continue
            metrics = result.get("metrics")
            for metric in metrics[:30] if isinstance(metrics, list) else []:
                if not isinstance(metric, dict):
                    continue
                try:
                    value = float(metric["value"])
                except (ValueError, TypeError, KeyError):
                    continue
                if not math.isfinite(value) or isinstance(metric["value"], bool):
                    continue
                name = str(metric.get("name") or metric.get("type") or "Score")[:150]
                dataset_name = str(dataset.get("name") or dataset.get("type") or "Unspecified dataset")[:150]
                identity = " · ".join(
                    str(v)
                    for v in (
                        dataset_name,
                        dataset.get("config"),
                        dataset.get("split"),
                        name,
                        metric.get("config"),
                    )
                    if v
                )
                values.append(
                    {
                        "key": identity,
                        "name": name,
                        "dataset": dataset_name,
                        "value": value,
                        "source": "Publisher model card",
                        "verified": False,
                    }
                )
    return values[:100]


def normalize(data):
    repo = data["id"]
    card = data.get("cardData") or {}
    config = data.get("config") or {}
    files = {
        f["rfilename"]: f.get("size")
        for f in data.get("siblings", [])
        if isinstance(f, dict) and isinstance(f.get("rfilename"), str)
    }
    sizes = {name: size for name, size in files.items() if isinstance(size, int) and size >= 0}
    task = data.get("pipeline_tag") or card.get("pipeline_tag") or "unknown"
    if repo in LISTENERS:
        # Not every publisher says what their model is for.
        task = "automatic-speech-recognition"
    tags = [str(t)[:120] for t in data.get("tags", []) if isinstance(t, str)][:80]
    family = config.get("model_type")
    pipeline = (config.get("diffusers") or {}).get("_class_name")
    runner = None
    selected = []
    support = "Discoverable here; this task needs a runner that Servus does not yet provide."
    if (
        task == "text-generation"
        and family in SUPPORTED_FAMILIES
        and "config.json" in files
        and "tokenizer_config.json" in files
    ):
        weights = [
            n
            for n in files
            if "/" not in n
            and n.endswith(".safetensors")
            and (n == "model.safetensors" or n.startswith("model-"))
        ]
        if weights:
            runner = "text"
            selected = list(set(weights) | (set(files) & ASSETS))
            support = "Text import candidate. Servus verifies the tokenizer, configuration and weights before downloading."
    elif task == "text-to-image" and pipeline in PIPELINES and "model_index.json" in files:
        runner = "image"
        selected, _ = select_files([SimpleNamespace(rfilename=n) for n in files])
        family = PIPELINES[pipeline]
        support = "Supported image family. Import validates the full pipeline before downloading."
    elif repo in VOICES or repo in LISTENERS:
        model = VOICES.get(repo) or MODELS[LISTENERS[repo]]
        runner = "speech"
        selected = [name for name in model.files if name in files]
        support = "Built into Servus: it is under Models, Voice."
    gguf = variants({name: size or 0 for name, size in files.items()})
    if (
        not runner
        and task in {"text-generation", "image-text-to-text"}
        and any(v["compatible"] for v in gguf)
    ):
        runner = "text"
        support = "GGUF chat candidate: choose one quantization in the import dialog. llama.cpp checks architecture support when loading; vision inputs are not enabled."
    weight_files = [n for n in files if n.endswith((".safetensors", ".gguf", ".bin", ".pt", ".pth", ".onnx"))]

    def total(names):
        return sum(sizes[n] for n in names) if names and all(n in sizes for n in names) else None

    parameters = (data.get("safetensors") or {}).get("total")
    return {
        "id": key(repo),
        "repo": repo,
        "name": repo.split("/")[-1],
        "task": task,
        "task_label": TASKS.get(task, task.replace("-", " ").title()),
        "tags": tags,
        "license": str(card.get("license") or "Not specified")[:160],
        "languages": card.get("language", []),
        "revision": data.get("sha"),
        "updated_at": data.get("lastModified"),
        "refreshed_at": now(),
        "downloads": max(0, int(data.get("downloads") or 0)),
        "likes": max(0, int(data.get("likes") or 0)),
        "parameters": parameters if isinstance(parameters, int) and parameters > 0 else None,
        "download_bytes": total(selected),
        "weight_bytes": total(weight_files),
        "repository_bytes": total(list(files)),
        "size_kind": "Selected import files"
        if selected
        else "Repository weight files (may include variants)",
        "files": [
            {"name": n, "bytes": sizes.get(n), "selected": n in selected} for n in sorted(files)[:1500]
        ],
        "gated": bool(data.get("gated")),
        "runner": runner,
        "selection_required": bool(gguf and not selected and runner == "text"),
        "family": family,
        "support": support,
        "formats": sorted({PurePosixPath(n).suffix.lstrip(".") for n in weight_files}),
        "evaluations": evaluations(data),
        "source_url": "https://huggingface.co/" + repo,
    }


def fit(record, hardware):
    size = record.get("download_bytes")
    if not record.get("runner") or not size:
        return {
            "status": "unknown",
            "recommended": False,
            "reason": "Runtime or selected download size is not verified.",
            "estimated_bytes": None,
        }
    # Speech models are small and work on the processor of any computer.
    gpu = None if record["runner"] == "speech" else hardware["gpu"]["total_bytes"]
    available = gpu * 0.85 if gpu else hardware["ram_available"] * 0.8
    # Capacity is separate from measured speed. Context/activations need extra memory.
    estimated = size * (1.3 if gpu else 2.5) + 1024**3
    if record["runner"] == "image":
        estimated = max(estimated, {"sd": 6, "sdxl": 10, "flux": 20}.get(record.get("family"), 8) * 1024**3)
    fits = estimated <= available
    return {
        "status": "fits" if fits else "large",
        "recommended": fits and not record.get("gated"),
        "estimated_bytes": round(estimated),
        "available_bytes": round(available),
        "reason": "Supported import and estimated memory fit. Confirm speed with a model benchmark."
        if fits
        else "Estimated memory is tight. Smaller weights or a shorter context may help.",
    }
