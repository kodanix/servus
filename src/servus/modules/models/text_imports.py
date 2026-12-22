"""Import complete, built-in Transformers chat models without remote Python code."""

import json
import shutil
from pathlib import Path, PurePosixPath

from huggingface_hub import HfApi, hf_hub_download
from huggingface_hub.errors import HfHubHTTPError

from servus.core.config import UserError
from servus.core.identity import now, uid
from servus.core.ports import Catalogue, ModelDownloader
from servus.infrastructure.huggingface.source import parse_source
from servus.modules.models import gguf

ASSETS = {
    "config.json",
    "generation_config.json",
    "tokenizer.json",
    "tokenizer_config.json",
    "tokenizer.model",
    "special_tokens_map.json",
    "added_tokens.json",
    "vocab.json",
    "vocab.txt",
    "merges.txt",
    "spiece.model",
    "sentencepiece.bpe.model",
    "chat_template.jinja",
    "model.safetensors.index.json",
    "README.md",
    "LICENSE",
    "LICENSE.txt",
}

# Deliberately match the pinned Transformers 4.57 runtime without importing its
# lazy ML modules on HTTP inspection threads while the worker loads a pipeline.
SUPPORTED_FAMILIES = {
    "qwen2",
    "qwen3",
    "llama",
    "mistral",
    "gemma",
    "gemma2",
    "phi",
    "phi3",
    "gpt2",
    "gpt_neox",
    "falcon",
    "granite",
    "olmo",
    "olmo2",
    "smollm3",
}


def read_json(path):
    path = Path(path)
    if not path.is_file() or path.stat().st_size > 4 * 1024 * 1024:
        raise UserError(f"Missing or oversized {path.name}. Choose a complete Transformers model folder.")
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(value, dict):
            raise ValueError()
        return value
    except (ValueError, UnicodeError) as exc:
        raise UserError(f"{path.name} is not a valid model configuration.") from exc


def check_config(config):
    family = config.get("model_type")
    if not isinstance(family, str) or family not in SUPPORTED_FAMILIES or config.get("is_encoder_decoder"):
        raise UserError(
            "Choose a text chat model supported by this installed Transformers runtime, such as Qwen2.5 Instruct, Llama or Mistral. Image and remote-code-only models are not supported here."
        )
    if config.get("quantization_config"):
        raise UserError(
            "This Transformers runner does not support GPTQ/AWQ/bitsandbytes weights. Choose standard safetensors or a GGUF conversion for llama.cpp."
        )
    return family


def check_folder(path):
    if not path.is_dir():
        raise UserError(
            "Choose a complete model folder for Transformers, or import a GGUF file through the GGUF runner."
        )
    config = read_json(path / "config.json")
    family = check_config(config)
    tokenizer = read_json(path / "tokenizer_config.json")
    if not tokenizer.get("chat_template") and not (path / "chat_template.jinja").is_file():
        raise UserError(
            "This model has no chat template. Choose an Instruct or Chat model with its tokenizer files."
        )
    if not any(
        (path / name).is_file()
        for name in (
            "tokenizer.json",
            "tokenizer.model",
            "spiece.model",
            "sentencepiece.bpe.model",
            "vocab.json",
            "vocab.txt",
        )
    ):
        raise UserError("The model folder is missing its tokenizer vocabulary.")
    if (path / "model.safetensors").is_file():
        weights = [path / "model.safetensors"]
    elif (path / "model.safetensors.index.json").is_file():
        index = read_json(path / "model.safetensors.index.json")
        mapping = index.get("weight_map", {})
        if not isinstance(mapping, dict) or not mapping:
            raise UserError("The model shard index is empty or invalid.")
        if any(not isinstance(name, str) for name in mapping.values()):
            raise UserError("The model shard index contains an unsupported path.")
        names = set(mapping.values())
        if any(
            not isinstance(name, str)
            or PurePosixPath(name).name != name
            or "\\" in name
            or not name.endswith(".safetensors")
            for name in names
        ):
            raise UserError("The model shard index contains an unsupported path.")
        weights = [path / name for name in names]
    else:
        raise UserError(
            "No model.safetensors or safetensors shard index was found. Pick a complete safetensors model."
        )
    if any(not file.is_file() or file.stat().st_size < 8 for file in weights):
        raise UserError("The model is missing one or more weight shards. Finish downloading the model first.")
    return family, sum(file.stat().st_size for file in weights)


class TextModels:
    def __init__(self, store: Catalogue, downloader: ModelDownloader):
        self.store, self.downloader = store, downloader
        self.root = store.settings.data_dir / "text-models"
        preferences = next((r for r in store.list("settings") if r["id"] == "storage"), {})
        self.root = Path(preferences.get("text_root", self.root))
        self.root.mkdir(parents=True, exist_ok=True)

    def inspect(self, source, token=None, *, require_compatible=True, filename=None):
        repo, revision, linked_file = parse_source(source)
        if filename and linked_file and filename != linked_file:
            raise UserError("The selected file does not match the file link.")
        filename = filename or linked_file
        if filename and not filename.lower().endswith(".gguf"):
            raise UserError("Paste the model repository link, not a single weight-file link.")
        try:
            info = HfApi(token=token).model_info(repo, revision=revision, files_metadata=True)
            files = {item.rfilename: item.size or 0 for item in info.siblings}
            try:
                has_gguf = any(name.lower().endswith(".gguf") for name in files)
                if has_gguf and (
                    filename
                    or "model.safetensors" not in files
                    and "model.safetensors.index.json" not in files
                ):
                    preview = gguf.preview(repo, info, files, filename)
                else:
                    try:
                        preview = self._compatible_preview(repo, info, files, token)
                    except UserError:
                        # A repository that carries both formats is still usable through its GGUF files.
                        if not has_gguf:
                            raise
                        preview = gguf.preview(repo, info, files, filename)
            except UserError as exc:
                if require_compatible:
                    raise
                sizes = {item.rfilename: item.size for item in info.siblings}
                weights = [size for name, size in sizes.items() if name.endswith(".safetensors")]
                card = info.card_data.to_dict() if info.card_data else {}
                return {
                    "id": repo,
                    "revision": info.sha,
                    "url": f"https://huggingface.co/{repo}",
                    "license": card.get("license", "Not specified"),
                    "can_import": False,
                    "compatibility_reason": str(exc),
                    "repository_size_bytes": sum(sizes.values())
                    if sizes and all(size is not None for size in sizes.values())
                    else None,
                    "weight_size_bytes": sum(weights)
                    if weights and all(size is not None for size in weights)
                    else None,
                    "size_note": "Repository totals include all files. Weight total includes all safetensors variants; no compatible download is planned.",
                }
            return {**preview, "can_import": True} if not require_compatible else preview
        except UserError:
            raise
        except HfHubHTTPError as exc:
            raise UserError(
                "Could not access this Hugging Face model. Check the repository and your access; gated models need an approved read token."
            ) from exc
        except Exception as exc:
            raise UserError(
                "Could not inspect this text model. Check the repository link and your connection."
            ) from exc

    @staticmethod
    def _compatible_preview(repo, info, files, token):
        if "config.json" not in files or "tokenizer_config.json" not in files:
            raise UserError(
                "Choose a complete Transformers Instruct/Chat repository with config.json and tokenizer_config.json."
            )
        config = read_json(hf_hub_download(repo, "config.json", revision=info.sha, token=token))
        family = check_config(config)
        tokenizer = read_json(hf_hub_download(repo, "tokenizer_config.json", revision=info.sha, token=token))
        if not tokenizer.get("chat_template") and "chat_template.jinja" not in files:
            raise UserError(
                "This repository does not provide a chat template. Choose an Instruct or Chat model."
            )
        if "model.safetensors" in files:
            weights = ["model.safetensors"]
        elif "model.safetensors.index.json" in files:
            mapping = read_json(
                hf_hub_download(repo, "model.safetensors.index.json", revision=info.sha, token=token)
            ).get("weight_map", {})
            if not isinstance(mapping, dict):
                raise UserError("Invalid safetensors shard index.")
            weights = sorted(set(mapping.values()))
            if not weights or any(
                not isinstance(name, str)
                or PurePosixPath(name).name != name
                or "\\" in name
                or not name.endswith(".safetensors")
                or name not in files
                for name in weights
            ):
                raise UserError("Incomplete or unsupported safetensors shard index.")
        else:
            raise UserError(
                "No supported weights found. Choose a complete safetensors model or a GGUF repository; pickle weights are not loaded."
            )
        selected = sorted((set(files) & ASSETS) | set(weights))
        if "model.safetensors" in weights:
            selected = [name for name in selected if name != "model.safetensors.index.json"]
        card = info.card_data.to_dict() if info.card_data else {}
        return {
            "id": repo,
            "revision": info.sha,
            "family": family,
            "license": card.get("license", "Not specified"),
            "files": selected,
            "file_sizes": {name: files[name] for name in selected},
            "size_bytes": sum(files[name] for name in selected),
            "url": f"https://huggingface.co/{repo}",
        }

    def register(self, path, **metadata):
        is_gguf = path.is_file() and path.suffix.lower() == ".gguf"
        details = {}
        if is_gguf:
            family, size, header = gguf.check_file(path)
            details = {
                "backend": "llama.cpp",
                "format": "GGUF",
                "context_window": min(int(header.get(family + ".context_length", 8192)), 2000000),
                "max_output_tokens": 16384,
            }
        else:
            family, size = check_folder(path)
        existing = next((m for m in self.store.list("text_model") if m["path"] == str(path)), None)
        if existing:
            return existing
        return self.store.put(
            "text_model",
            {
                "id": uid(),
                "name": path.name,
                "path": str(path),
                "family": family,
                "size_bytes": size,
                "format": "Transformers safetensors",
                "license": "User supplied",
                "source": "local",
                "repo": None,
                "created_at": now(),
                **details,
                **metadata,
            },
        )

    def import_local(self, request, context):
        path = Path(request.path.strip().strip('"')).expanduser().resolve()
        context.check()
        context.update(10, "Checking model and tokenizer files")
        if path.is_dir() and not (path / "config.json").exists():
            choices = [
                v
                for v in gguf.variants({p.name: p.stat().st_size for p in path.glob("*.gguf")})
                if v["compatible"]
            ]
            if len(choices) == 1:
                path = path / choices[0]["filename"]
            elif choices:
                raise UserError(
                    "This folder has several GGUF variants. Select one .gguf file, not the whole folder."
                )
        if path.suffix.lower() == ".gguf":
            gguf.check_file(path)
            self.ensure_gguf_runtime(context)
        record = self.register(path, runtime_config=request.runtime_config.model_dump())
        context.update(100, "Text model ready")
        return record

    def import_hub(self, request, context):
        context.update(1, "Inspecting text model")
        info = self.inspect(request.source, request.token, filename=request.filename)
        if info.get("selection_required"):
            raise UserError(
                "Choose one GGUF quantization from Inspect model, then import its filename. Servus never downloads every variant."
            )
        if getattr(context, "record", {}).get("payload"):
            payload = dict(context.record["payload"])
            payload["request"] = {
                **payload["request"],
                "source": f"https://huggingface.co/{info['id']}/tree/{info['revision']}",
                "filename": info.get("filename"),
            }
            context.update(1, "Model revision selected", payload=payload)
        if info.get("backend") == "llama.cpp":
            self.ensure_gguf_runtime(context)
        folder = self.root / (info["id"].replace("/", "--") + "--" + info["revision"][:12])
        folder.mkdir(exist_ok=True)
        needed = sum(
            max(
                0,
                info["file_sizes"][name]
                - ((folder / name).stat().st_size if (folder / name).is_file() else 0),
            )
            for name in info["files"]
        )
        if shutil.disk_usage(folder).free < needed + 1024**3:
            raise UserError(
                "Not enough disk space for this model. Keep at least 1 GB free after the download."
            )
        self.downloader.download(
            info["id"], info["revision"], info["files"], info["file_sizes"], folder, request.token, context
        )
        context.check()
        record = self.register(
            folder / info["filename"] if info.get("backend") == "llama.cpp" else folder,
            name=Path(info["filename"]).stem if info.get("filename") else info["id"].split("/")[-1],
            repo=info["id"],
            revision=info["revision"],
            license=info["license"],
            source="huggingface",
            filename=info.get("filename"),
            runtime_config=request.runtime_config.model_dump(),
        )
        context.update(100, "Text model ready")
        return record

    def ensure_gguf_runtime(self, context):
        from servus.infrastructure.llama_cpp.installation import ensure_runtime

        return ensure_runtime(self.store.settings.data_dir, context)

    def configure(self, model_id, request):
        record = self.store.get("text_model", model_id)
        if record.get("backend") != "llama.cpp":
            raise UserError("These memory settings apply to GGUF models.")
        from servus.modules.chat.memory import model_limits

        if request.context_window > model_limits(record)[0]:
            raise UserError("This context exceeds the model's declared context limit.")
        record["runtime_config"] = request.model_dump()
        return self.store.put("text_model", record)
