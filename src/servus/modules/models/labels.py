"""Small, evidence-based labels. Read metadata, never tensors or repository code."""

import json
import struct
from pathlib import Path

from huggingface_hub import ModelCard

from servus.modules.models.grouping import clean_names, organize

LABEL_VERSION = 2
FAMILIES = {"sd": "SD 1.x", "sdxl": "SDXL", "flux": "FLUX.1"}
DTYPES = {"F16": "FP16", "BF16": "BF16", "F32": "FP32", "F64": "FP64"}


def header_metadata(path: Path):
    """The safetensors header is bounded; model weights never enter memory."""
    try:
        with path.open("rb") as stream:
            size = struct.unpack("<Q", stream.read(8))[0]
            if size > 16 * 1024 * 1024:
                return {}, set()
            header = json.loads(stream.read(size))
        if not isinstance(header, dict):
            return {}, set()
        metadata = header.get("__metadata__", {})
        dtypes = {
            value.get("dtype")
            for key, value in header.items()
            if key != "__metadata__" and isinstance(value, dict) and isinstance(value.get("dtype"), str)
        }
        return metadata if isinstance(metadata, dict) else {}, dtypes
    except (OSError, ValueError, struct.error):
        return {}, set()


def local_metadata(path: Path):
    metadata, dtypes = {}, set()
    if path.is_dir():
        readme = path / "README.md"
        if readme.is_file() and readme.stat().st_size <= 1024 * 1024:
            try:
                metadata = ModelCard.load(readme).data.to_dict()
            except Exception:
                # A malformed optional model card must not prevent importing weights.
                pass
        # At most twelve headers from the installed inference components.
        files = sorted(path.glob("*/*.safetensors"))[:12]
        if any(".fp16." in file.name for file in files):
            files = [file for file in files if ".fp16." in file.name]
    else:
        files = [path] if path.suffix == ".safetensors" else []
    for file in files:
        values, precision = header_metadata(file)
        metadata.update(values)
        dtypes.update(precision)
    return metadata, dtypes


def publisher_tags(metadata):
    """Use only explicit tags, not guesses from names, prompts or training data."""
    result = []
    for key in ("tags", "modelspec.tags"):
        values = metadata.get(key, [])
        if isinstance(values, str):
            try:
                values = json.loads(values)
            except ValueError:
                values = values.split(",")
        if not isinstance(values, list):
            continue
        for value in values[:60]:
            if not isinstance(value, str):
                continue
            value = value.strip().lower()
            if not value or len(value) > 48 or ":" in value or "/" in value:
                continue
            if value in {"diffusers", "safetensors", "pytorch", "text-to-image", "license", "en"}:
                continue
            if value not in result:
                result.append(value)
    return result[:16]


def build_labels(record, metadata=None, dtypes=()):
    labels = []

    def add(name, category, source):
        if name and not any(label["name"].lower() == name.lower() for label in labels):
            labels.append({"name": name, "category": category, "source": source})

    add(
        FAMILIES.get(record.get("family")),
        "family",
        record.get("family_source", "import" if record.get("format") == "single" else "detected"),
    )
    if record.get("kind"):
        add("LoRA" if record["kind"] == "lora" else "Base model", "kind", "detected")
    if record.get("format"):
        add("Diffusers" if record["format"] == "diffusers" else "Safetensors", "format", "detected")
    for dtype in sorted(set(dtypes) & DTYPES.keys()):
        add(DTYPES.get(dtype), "precision", "detected")
    for tag in publisher_tags(metadata or {}):
        add(tag, "tag", "publisher")
    for label in clean_names(record.get("custom_labels", [])):
        add(label, "custom", "custom")
    return labels


def annotate(record, metadata=None):
    local, dtypes = local_metadata(Path(record["path"]))
    # Preserve Hub metadata so refreshing labels also works offline.
    publisher = dict(record.get("publisher_metadata", {}))
    publisher.update(local)
    if metadata:
        publisher.update(metadata)
    # Store only the tags actually used, not arbitrary training metadata.
    publisher = {"tags": publisher_tags(publisher)}
    return organize(
        {
            **record,
            "publisher_metadata": publisher,
            "labels": build_labels(record, publisher, dtypes),
            "labels_version": LABEL_VERSION,
        }
    )
