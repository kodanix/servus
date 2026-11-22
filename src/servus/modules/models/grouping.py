"""Evidence-based model collections. Organization never moves weight files."""

import hashlib

DIMENSIONS = ("architecture", "type", "style", "source")
STYLE_TAGS = {
    "photography": (
        "Photography",
        {"photography", "photorealistic", "photorealism", "realistic", "ultra-realistic", "photo-realistic"},
    ),
    "anime": ("Anime", {"anime", "manga"}),
    "illustration": (
        "Illustration",
        {"illustration", "illustrations", "digital-art", "concept-art", "painting"},
    ),
    "3d": ("3D", {"3d", "3d-render", "3d-rendering"}),
    "pixel-art": ("Pixel art", {"pixel-art", "pixelart"}),
}


def clean_names(values, limit=24):
    result, seen = [], set()
    for value in values:
        name = value.strip()
        if name and name.casefold() not in seen:
            result.append(name)
            seen.add(name.casefold())
    return result[:limit]


def smart_groups(record):
    dimensions = record.get("group_dimensions", DIMENSIONS)
    groups = []

    def add(dimension, key, name, reason):
        groups.append({"id": f"{dimension}:{key}", "name": name, "dimension": dimension, "reason": reason})

    if "architecture" in dimensions:
        family = record.get("family", "unknown")
        add(
            "architecture",
            family,
            {"sd": "SD 1.x", "sdxl": "SDXL", "flux": "FLUX.1"}.get(family, "Unknown architecture"),
            "Model architecture recorded at import",
        )
    if "type" in dimensions:
        kind = record.get("kind", "unknown")
        add("type", kind, {"model": "Base models", "lora": "LoRAs"}.get(kind, "Other models"), "Model type")
    if "source" in dimensions:
        source = record.get("source", "local")
        add(
            "source",
            source,
            {"huggingface": "Hugging Face", "local": "Local files", "training": "Trained in Servus"}.get(
                source, source
            ),
            "Where the model was added",
        )
    if "style" in dimensions:
        tags = {
            label["name"].strip().lower().replace("_", "-").replace(" ", "-")
            for label in record.get("labels", [])
            if label.get("category") in {"tag", "custom"}
        }
        matches = 0
        for key, (name, aliases) in STYLE_TAGS.items():
            evidence = sorted(tags & aliases)
            if evidence:
                add("style", key, name, "Declared tag: " + ", ".join(evidence))
                matches += 1
        if not matches:
            add(
                "style",
                "unclassified",
                "Unclassified",
                "No recognized style tag; no guess was made from the filename",
            )
    for name in clean_names(record.get("collections", [])):
        key = hashlib.sha256(name.casefold().encode()).hexdigest()[:16]
        add("custom", key, name, "Custom collection")
    return groups


def organize(record):
    return {**record, "auto_groups": smart_groups(record)}
