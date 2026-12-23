"""Hugging Face discovery and safe, resumable local model imports.

Only built-in Diffusers pipelines and safetensors weights are accepted. Model
repositories are data: their Python code is never downloaded or executed.
"""

import json
import logging
from pathlib import Path, PurePosixPath

from huggingface_hub import HfApi, hf_hub_download
from huggingface_hub.errors import HfHubHTTPError

from servus.core.config import Cancelled, UserError
from servus.core.identity import now, uid
from servus.core.ports import Catalogue, ModelDownloader
from servus.infrastructure.huggingface.downloads import DownloadService, require_space
from servus.infrastructure.huggingface.source import parse_source
from servus.modules.models.labels import LABEL_VERSION, annotate, build_labels, publisher_tags

PIPELINES = {
    "StableDiffusionPipeline": "sd",
    "StableDiffusionXLPipeline": "sdxl",
    "FluxPipeline": "flux",
}
COMPONENTS = {
    "unet",
    "vae",
    "text_encoder",
    "text_encoder_2",
    "text_encoder_3",
    "tokenizer",
    "tokenizer_2",
    "tokenizer_3",
    "scheduler",
    "transformer",
    "safety_checker",
    "feature_extractor",
}
CONFIG_REPOS = {
    "sd": "stable-diffusion-v1-5/stable-diffusion-v1-5",
    "sdxl": "stabilityai/stable-diffusion-xl-base-1.0",
}
TITLES = {
    (
        "stable-diffusion-v1-5/stable-diffusion-v1-5",
        "v1-5-pruned-emaonly.safetensors",
    ): "Stable Diffusion 1.5",
    ("stabilityai/stable-diffusion-xl-base-1.0", "sd_xl_base_1.0.safetensors"): "Stable Diffusion XL",
    ("SG161222/RealVisXL_V5.0", "RealVisXL_V5.0_fp16.safetensors"): "RealVisXL V5.0",
    (
        "RunDiffusion/Juggernaut-XL-v9",
        "Juggernaut-XL_v9_RunDiffusionPhoto_v2.safetensors",
    ): "Juggernaut XL v9",
    ("Lykon/AbsoluteReality", "AbsoluteReality_1.8.1_pruned.safetensors"): "AbsoluteReality 1.8.1",
    ("Lykon/DreamShaper", "DreamShaper_8_pruned.safetensors"): "DreamShaper 8",
    ("cagliostrolab/animagine-xl-4.0", "animagine-xl-4.0-opt.safetensors"): "Animagine XL 4.0",
}
logger = logging.getLogger(__name__)


def read_header(path: Path):
    """The tensor names and metadata at the start of a safetensors file.

    Read by hand: the library needs PyTorch for this, which the installed app only
    downloads once there is a picture to make.
    """
    try:
        size = path.stat().st_size
        with path.open("rb") as file:
            length = int.from_bytes(file.read(8), "little")
            if not 2 <= length <= min(size - 8, 100_000_000):
                raise ValueError
            header = json.loads(file.read(length))
        metadata = header.pop("__metadata__", None) or {}
        if max((entry["data_offsets"][1] for entry in header.values()), default=0) != size - 8 - length:
            raise ValueError
        return list(header), metadata
    except (OSError, ValueError, KeyError, TypeError, IndexError, AttributeError) as exc:
        logger.info("Unreadable weights %s: %r", path.name, exc)
        raise UserError("This is not a readable safetensors file.") from exc


def detect_family(keys, metadata):
    """The family by the names of the weights, or by what the file says about its architecture.

    Only these two count. A header also holds descriptions and even a preview picture as text, where
    any short word turns up by chance.
    """
    names = " ".join(keys)
    if "double_blocks" in names or "single_transformer_blocks" in names:
        return "flux"
    if "conditioner.embedders.1" in names or "lora_te2" in names:
        return "sdxl"
    if "cond_stage_model" in names:
        return "sd"
    declared = " ".join(
        str(metadata.get(key, "")) for key in ("modelspec.architecture", "ss_base_model_version")
    ).lower()
    if "flux" in declared:
        return "flux"
    if "sdxl" in declared or "stable-diffusion-xl" in declared:
        return "sdxl"
    if "stable-diffusion-v1" in declared or "sd_v1" in declared:
        return "sd"
    return None


def family_from_file(path: Path, kind: str, requested: str):
    keys, metadata = read_header(path)
    is_lora = any("lora_" in key.lower() or ".lora" in key.lower() for key in keys)
    if kind == "model" and is_lora:
        raise UserError("This file is a LoRA. Choose ‘LoRA add-on’ when importing it.")
    if kind == "lora" and not is_lora:
        raise UserError("This file does not appear to contain LoRA weights.")
    detected = detect_family(keys, metadata)
    if detected and requested != "auto" and detected != requested:
        raise UserError(f"The file appears to be {detected.upper()}, not {requested.upper()}.")
    family = detected or (requested if requested != "auto" else None)
    if not family:
        raise UserError("Could not identify the model family. Select SDXL, SD 1.x, or FLUX when importing.")
    if family == "flux" and kind == "model":
        raise UserError("Import FLUX as a full Hugging Face Diffusers repository or local Diffusers folder.")
    return family


def select_files(siblings: list, config_only=False):
    """Avoid duplicate fp32/fp16 weights, legacy pickle weights, and unrelated assets."""
    paths = [s.rfilename for s in siblings]
    selected = []
    has_variant = any(".fp16." in path and path.endswith(".safetensors") for path in paths)
    for path in paths:
        parts = PurePosixPath(path).parts
        if ".." in parts or "\\" in path or path.startswith("/"):
            raise UserError("The repository contains an invalid file path.")
        if len(parts) == 1:
            if path in {"model_index.json", "README.md", "LICENSE", "LICENSE.md", "LICENSE.txt"}:
                selected.append(path)
            continue
        if parts[0] not in COMPONENTS:
            continue
        if path.endswith((".json", ".txt", ".model")):
            if not path.endswith(".safetensors.index.json") or not config_only:
                selected.append(path)
        elif not config_only and path.endswith(".safetensors"):
            if ".fp16." in path or path.replace(".safetensors", ".fp16.safetensors") not in paths:
                # Ignore other training variants, such as non-EMA weights.
                if ".non_ema." not in path and ".bf16." not in path:
                    selected.append(path)
    return selected, "fp16" if has_variant and not config_only else None


class ModelLibrary:
    def __init__(self, store: Catalogue, downloader: ModelDownloader | None = None):
        self.store = store
        self.downloader = downloader or DownloadService()
        self.root = store.settings.data_dir / "models"
        preferences = next((r for r in store.list("settings") if r["id"] == "storage"), {})
        self.root = Path(preferences.get("image_root", self.root))
        self.root.mkdir(parents=True, exist_ok=True)
        for record in store.list("model"):
            if record.get("labels_version") != LABEL_VERSION:
                self.store.put("model", annotate(record))

    def refresh_labels(self, model_id):
        return self.store.put("model", annotate(self.store.get("model", model_id)))

    def search(self, query: str):
        try:
            models = HfApi().list_models(
                search=query or None,
                pipeline_tag="text-to-image",
                filter="diffusers",
                sort="downloads",
                limit=12,
                cardData=True,
            )
            return [
                {
                    "id": item.id,
                    "downloads": item.downloads or 0,
                    "license": str((item.card_data or {}).get("license", "Not listed")),
                }
                for item in models
            ]
        except Exception as exc:
            raise UserError(
                "Could not reach Hugging Face. Check your internet connection and try again."
            ) from exc

    def inspect(self, source: str, token=None):
        repo, revision, filename = parse_source(source)
        try:
            info = HfApi(token=token).model_info(repo, revision=revision, files_metadata=True, timeout=30)
            files = [s.rfilename for s in info.siblings]
            config = None
            if "model_index.json" in files:
                config_path = hf_hub_download(repo, "model_index.json", revision=info.sha, token=token)
                config = json.loads(Path(config_path).read_text(encoding="utf-8"))
            pipeline = config.get("_class_name") if config else None
            family = PIPELINES.get(pipeline)
            selected, variant = select_files(info.siblings)
            sizes = {s.rfilename: s.size or 0 for s in info.siblings}
            checkpoints = [f for f in files if f.endswith(".safetensors") and "/" not in f]
            metadata = {
                "tags": list(getattr(info, "tags", None) or []) + publisher_tags(info.card_data or {})
            }
            return {
                "id": repo,
                "revision": info.sha,
                "license": str((info.card_data or {}).get("license", "Not listed")),
                "pipeline": pipeline,
                "family": family,
                "publisher_metadata": metadata,
                "labels": build_labels({"family": family}, metadata),
                "supported": bool(family),
                "gated": bool(info.gated),
                "size_bytes": sum(sizes.get(f, 0) for f in selected),
                "variant": variant,
                "files": selected,
                "file_sizes": sizes,
                "checkpoints": checkpoints,
                "selected_file": filename,
                "url": f"https://huggingface.co/{repo}",
                "reason": None
                if family
                else "Choose a safetensors checkpoint or LoRA below. Full repositories currently support SD 1.x, SDXL, and FLUX.1.",
            }
        except UserError:
            raise
        except HfHubHTTPError as exc:
            code = exc.response.status_code if exc.response is not None else 0
            if code in {401, 403}:
                raise UserError(
                    "This model needs Hugging Face access. Accept its terms on Hugging Face, then provide a read token."
                ) from exc
            if code == 404:
                raise UserError(
                    "Model or revision not found. Check the link and access permissions."
                ) from exc
            raise UserError("Hugging Face could not complete the request. Try again shortly.") from exc
        except Exception as exc:
            raise UserError(
                "Could not inspect this model. Check the link and your internet connection."
            ) from exc

    def _configs(self, family, target, token, context):
        repo = CONFIG_REPOS[family]
        info = HfApi(token=token).model_info(repo, files_metadata=True, timeout=30)
        files, _ = select_files(info.siblings, config_only=True)
        self.downloader.download(
            repo,
            info.sha,
            files,
            {s.rfilename: s.size or 0 for s in info.siblings},
            target,
            token,
            context,
            94,
            4,
        )
        return str(target), {"repo": repo, "revision": info.sha}

    def import_hub(self, request, context):
        details = self.inspect(request.source, request.token)
        if getattr(context, "record", {}).get("payload"):
            payload = dict(context.record["payload"])
            payload["request"] = {
                **payload["request"],
                "source": f"https://huggingface.co/{details['id']}/tree/{details['revision']}",
            }
            if details.get("selected_file") and not payload["request"].get("filename"):
                payload["request"]["filename"] = details["selected_file"]
            context.update(1, "Model revision selected", payload=payload)
        filename = request.filename or details["selected_file"]
        kind = request.kind
        repo = details["id"]
        signature = f"{repo}@{details['revision']}:{filename or 'pipeline'}:{kind}"
        existing = next((m for m in self.store.list("model") if m.get("signature") == signature), None)
        if existing:
            return existing
        safe_name = repo.replace("/", "--") + "--" + details["revision"][:12]
        target = self.root / safe_name
        target.mkdir(exist_ok=True)
        config_path = None
        config_source = None
        if filename:
            if filename not in details["file_sizes"] or not filename.endswith(".safetensors"):
                raise UserError("Choose a safetensors file that belongs to this repository.")
            selected = [filename]
            selected += [f for f in details["files"] if f.startswith(("README", "LICENSE"))]
        else:
            if kind == "lora" or not details["supported"]:
                raise UserError("Select a specific safetensors file for this import.")
            selected = details["files"]
            if not any(f.endswith(".safetensors") for f in selected):
                raise UserError("This repository has no supported safetensors weights.")
        require_space(target, selected, details["file_sizes"])
        try:
            self.downloader.download(
                repo, details["revision"], selected, details["file_sizes"], target, request.token, context
            )
            if filename:
                local_path = target / filename
                try:
                    family = family_from_file(local_path, kind, request.family)
                except UserError:
                    # Gigabytes that can never be used must not stay behind.
                    local_path.unlink(missing_ok=True)
                    raise
                if kind == "model":
                    config_path, config_source = self._configs(
                        family, target / "single-file-config", request.token, context
                    )
            else:
                local_path = target
                family = details["family"]
            context.check()
            record = {
                "id": uid(),
                # A chosen file is told apart by its own name; the picture models Servus suggests have a title.
                "name": TITLES.get((repo, filename))
                or (PurePosixPath(filename).stem if filename else repo.split("/")[-1]),
                "repo": repo,
                "path": str(local_path),
                "kind": kind,
                "family": family,
                "family_source": "import" if filename and request.family != "auto" else "detected",
                "format": "single" if filename else "diffusers",
                "license": details["license"],
                "revision": details["revision"],
                "config_path": config_path,
                "config_source": config_source,
                "variant": details["variant"] if not filename else None,
                "signature": signature,
                "created_at": now(),
                "source": "huggingface",
            }
            return self.store.put("model", annotate(record, details.get("publisher_metadata")))
        except (UserError, Cancelled):
            raise
        except Exception as exc:
            logger.exception("Model download failed for %s", repo)
            raise UserError(
                "The model download stopped. Check your internet connection and try again. It continues where it left off."
            ) from exc

    def import_local(self, request, context):
        path = Path(request.path).expanduser().resolve()
        if not path.exists():
            raise UserError("That file or folder could not be found.")
        config_path = None
        config_source = None
        variant = None
        if path.is_dir():
            if request.kind == "lora":
                raise UserError("Choose a safetensors file for a local LoRA.")
            try:
                config = json.loads((path / "model_index.json").read_text(encoding="utf-8"))
            except (OSError, ValueError) as exc:
                raise UserError(
                    "Choose a Diffusers folder containing model_index.json, or a safetensors file."
                ) from exc
            family = PIPELINES.get(config.get("_class_name"))
            if not family:
                raise UserError(
                    "This model architecture is not supported yet. Start with SD 1.x, SDXL, or FLUX.1."
                )
            variant = "fp16" if list(path.glob("*/*.fp16.safetensors")) else None
        else:
            if path.suffix != ".safetensors":
                raise UserError(
                    "Choose a .safetensors file. Pickle-based checkpoint files are not supported."
                )
            family = family_from_file(path, request.kind, request.family)
            if request.kind == "model":
                config_path, config_source = self._configs(
                    family, self.root / f"config-{family}", None, context
                )
        existing = next((m for m in self.store.list("model") if m["path"] == str(path)), None)
        if existing:
            return existing
        context.check()
        return self.store.put(
            "model",
            annotate(
                {
                    "id": uid(),
                    "name": path.stem,
                    "path": str(path),
                    "kind": request.kind,
                    "family": family,
                    "family_source": "import" if path.is_file() and request.family != "auto" else "detected",
                    "format": "diffusers" if path.is_dir() else "single",
                    "license": "User supplied",
                    "repo": None,
                    "revision": None,
                    "config_path": config_path,
                    "config_source": config_source,
                    "variant": variant,
                    "created_at": now(),
                    "source": "local",
                }
            ),
        )
