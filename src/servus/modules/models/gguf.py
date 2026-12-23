"""GGUF selection and bounded metadata inspection; never executes model code."""

import re
import struct
from pathlib import Path, PurePosixPath

from servus.core.config import UserError

SHARD = re.compile(r"^(.*)-(\d{5})-of-(\d{5})\.gguf$", re.I)
SCALARS = {0: "B", 1: "b", 2: "H", 3: "h", 4: "I", 5: "i", 6: "f", 7: "?", 10: "Q", 11: "q", 12: "d"}

# Parts of a model and models with another job, which are published in the same file format.
NOT_CHAT = re.compile(
    r"(?:^|[/._-])(?:mtp|draft|imatrix|whisper|asr|tts|vocoder|vae|clip|embed(?:ding)?s?|rerank(?:er)?)(?=[/._-]|$)",
    re.I,
)


def exclusion(name):
    value = name.lower()
    if NOT_CHAT.search(value):
        return "This file is not a chat model. It has another job, or is only one part of a model."
    if "patch" in value:
        return "Patch file: apply it to its base model outside Servus first."
    if "mmproj" in value or "projector" in value:
        return "Vision projector, not a standalone chat model."
    if any(word in value for word in ("ternary", "bonsai", "ptq1", "pq2_")):
        return "Requires the publisher's specialized llama.cpp fork."
    return None


def variants(files):
    result = []
    for name in sorted(files):
        if not name.lower().endswith(".gguf"):
            continue
        path = PurePosixPath(name)
        if path.is_absolute() or ".." in path.parts or "\\" in name or ":" in name:
            continue
        match = SHARD.match(name)
        if match and int(match[2]) != 1:
            continue
        parts = (
            [f"{match[1]}-{i:05}-of-{int(match[3]):05}.gguf" for i in range(1, int(match[3]) + 1)]
            if match and int(match[3]) <= 1000
            else [name]
        )
        reason = exclusion(name)
        if match and (int(match[3]) > 1000 or any(part not in files for part in parts)):
            reason = "Incomplete split GGUF; all shards are required."
        result.append(
            {
                "filename": name,
                "files": parts,
                "size_bytes": sum(files.get(p, 0) for p in parts),
                "compatible": not reason,
                "reason": reason,
            }
        )
    return result


def preview(repo, info, files, filename=None):
    choices = variants(files)
    if NOT_CHAT.search(repo):
        raise UserError("This is not a chat model. It was made for another job, such as speech or search.")
    if not any(choice["compatible"] for choice in choices):
        raise UserError(
            "This repository has no standalone GGUF chat candidate for the standard runtime. Projectors, patches and specialized forks need their own setup."
        )
    selected = next((v for v in choices if v["filename"] == filename), None)
    if filename and not selected:
        raise UserError("Choose a listed GGUF file (the first shard for a split model).")
    if selected and not selected["compatible"]:
        raise UserError(selected["reason"])
    if not selected and len([v for v in choices if v["compatible"]]) == 1:
        selected = next(v for v in choices if v["compatible"])
    card = info.card_data.to_dict() if info.card_data else {}
    picked = selected["files"] if selected else []
    return {
        "id": repo,
        "revision": info.sha,
        "family": "GGUF",
        "format": "GGUF",
        "backend": "llama.cpp",
        "license": card.get("license", "Not specified"),
        "variants": choices,
        "filename": selected["filename"] if selected else None,
        "selection_required": not selected,
        "files": picked,
        "file_sizes": {p: files[p] for p in picked},
        "size_bytes": sum(files[p] for p in picked),
        "url": f"https://huggingface.co/{repo}",
        "compatibility_note": "Chat uses the installed llama.cpp runtime. Architecture support is checked when loading; vision/audio inputs and publisher-specific forks are not enabled.",
    }


def metadata(path):
    """Read only a bounded GGUF header. Skip tokenizer arrays without retaining them."""
    with Path(path).open("rb") as file:

        def read(n):
            if n < 0 or file.tell() + n > 128 * 1024**2:
                raise ValueError("oversized metadata")
            data = file.read(n)
            if len(data) != n:
                raise ValueError("truncated metadata")
            return data

        def number(fmt):
            return struct.unpack("<" + fmt, read(struct.calcsize(fmt)))[0]

        def string(keep=True):
            size = number("Q")
            if size > 16 * 1024**2:
                raise ValueError("oversized string")
            data = read(size)
            return data.decode("utf-8") if keep else None

        def value(kind, keep=True):
            if kind in SCALARS:
                return number(SCALARS[kind])
            if kind == 8:
                return string(keep)
            if kind == 9:
                element, count = number("I"), number("Q")
                if element == 9 or count > 2_000_000:
                    raise ValueError("invalid array")
                if element in SCALARS:
                    read(struct.calcsize(SCALARS[element]) * count)
                elif element == 8:
                    for _ in range(count):
                        string(False)
                else:
                    raise ValueError("invalid array type")
                return None
            raise ValueError("unknown metadata type")

        try:
            if read(4) != b"GGUF" or number("I") not in {2, 3}:
                raise ValueError("unsupported header")
            tensors, count = number("Q"), number("Q")
            if not tensors or count > 100_000:
                raise ValueError("empty or oversized header")
            found = {}
            for _ in range(count):
                key = string()
                keep = key in {
                    "general.architecture",
                    "general.name",
                    "general.type",
                    "tokenizer.chat_template",
                    "split.count",
                    "split.no",
                } or key.endswith((".context_length", ".block_count"))
                item = value(number("I"), keep)
                if keep:
                    found[key] = item
            return found
        except (ValueError, UnicodeError, struct.error) as exc:
            raise UserError(f"Invalid or unsupported GGUF metadata in {Path(path).name}: {exc}.") from exc


def check_file(path):
    path = Path(path)
    if not path.is_file() or path.suffix.lower() != ".gguf":
        raise UserError("Choose a GGUF file, or the first shard of a split GGUF model.")
    if reason := exclusion(path.name):
        raise UserError(reason)
    found = metadata(path)
    family = found.get("general.architecture")
    if family == "whisper":
        raise UserError(
            "This model listens to speech, it cannot chat. The microphone button gets one by itself."
        )
    if not isinstance(family, str) or family in {"clip", "whisper"} or found.get("general.type") == "adapter":
        raise UserError("This file is only a part of a model. It cannot chat on its own.")
    if not found.get("tokenizer.chat_template"):
        raise UserError(
            "This GGUF has no chat template. Choose an Instruct/Chat GGUF with its template embedded."
        )
    siblings = {p.name: p.stat().st_size for p in path.parent.glob("*.gguf") if p.is_file()}
    selected = next((v for v in variants(siblings) if v["filename"] == path.name), None)
    if not selected or not selected["compatible"]:
        raise UserError("Choose the first GGUF shard and keep every numbered shard beside it.")
    if int(found.get("split.count", 1)) != len(selected["files"]):
        raise UserError("GGUF shard metadata does not match the available files.")
    return family, selected["size_bytes"], found


def weight_paths(record):
    """Derive sibling shard paths without storing duplicate absolute paths."""
    path = Path(record["path"])
    match = SHARD.match(path.name) if record.get("backend") == "llama.cpp" else None
    if match and 1 <= int(match[3]) <= 1000:
        return [
            path.with_name(f"{match[1]}-{i:05}-of-{int(match[3]):05}.gguf")
            for i in range(1, int(match[3]) + 1)
        ]
    return [path]
