"""Inference adapter. ML libraries are loaded lazily so the UI starts quickly."""

import gc
import importlib.util
import logging
import os
import secrets
import sys
import time
from pathlib import Path

from servus.core.config import Cancelled, UserError
from servus.infrastructure.persistence.resource_settings import ResourceSettings
from servus.infrastructure.persistence.store import Store
from servus.modules.images.policies import validate_generation
from servus.modules.images.repository import ImageRepository

logger = logging.getLogger(__name__)


def runtime_ready():
    return all(
        importlib.util.find_spec(name) is not None
        or (name == "torch" and os.environ.get("SERVUS_MANAGED_RUNTIME") == "1")
        for name in ("torch", "diffusers", "transformers", "accelerate")
    )


def generation_settings(model, request):
    family = model["family"]
    base = 512 if family == "sd" else 1024
    dimensions = {
        "square": (base, base),
        "landscape": (768, 512) if family == "sd" else (1216, 832),
        "portrait": (512, 768) if family == "sd" else (832, 1216),
    }
    schnell = family == "flux" and "schnell" in (model.get("repo") or model["name"]).lower()
    steps = {"quick": 12, "balanced": 25, "best": 40}[request.quality]
    if schnell:
        steps = {"quick": 2, "balanced": 4, "best": 4}[request.quality]
    cfg = 0.0 if schnell else (3.5 if family == "flux" else 7.0)
    if (model.get("repo") or "").lower() == "segmind/ssd-1b":
        cfg = 9.0
    width, height = dimensions[request.aspect]
    return {"width": width, "height": height, "num_inference_steps": steps, "guidance_scale": cfg}


def out_of_memory(exc):
    """Whether the computer ran out of memory, in the words of PyTorch, Linux or Windows."""
    text = f"{type(exc).__name__} {exc}".lower()
    # 1455 is what Windows says when a big file does not fit into memory and its paging file.
    return isinstance(exc, MemoryError) or any(
        words in text
        for words in ("out of memory", "outofmemory", "not enough memory", "paging file", "1455", "allocate")
    )


def reason(exc):
    """The first line of an error, short enough to show to a person."""
    text = (str(exc).strip() or type(exc).__name__).splitlines()[0]
    return text if len(text) <= 200 else text[:199] + "…"


class ImageEngine:
    def __init__(self, store: Store):
        self.store = store
        self.pipeline = None
        self.loaded_id = None
        # Models that only fit when their parts take turns on the graphics card.
        self.frugal = set()

    def unload(self):
        self.pipeline = None
        self.loaded_id = None
        gc.collect()
        if importlib.util.find_spec("torch"):
            import torch

            if torch.cuda.is_available():
                torch.cuda.empty_cache()

    def _load(self, model, context):
        if self.loaded_id == model["id"] and self.pipeline:
            return self.pipeline
        if not runtime_ready():
            raise UserError("The image engine is not installed. Run Setup-Servus.ps1 and restart the app.")
        import torch

        if model["family"] == "sd":
            from diffusers import StableDiffusionPipeline as pipeline_class
        elif model["family"] == "sdxl":
            from diffusers import StableDiffusionXLPipeline as pipeline_class
        else:
            from diffusers import FluxPipeline as pipeline_class

        self.unload()
        context.update(1, f"Loading {model['name']}… The first load can take a moment.")
        gpu = torch.cuda.is_available()
        dtype = (
            torch.bfloat16 if gpu and model["family"] == "flux" else (torch.float16 if gpu else torch.float32)
        )
        kwargs = {"torch_dtype": dtype, "use_safetensors": True, "local_files_only": True}
        if model["format"] == "single":
            kwargs["config"] = model["config_path"]
            if model["family"] == "sd":
                kwargs.update(safety_checker=None, requires_safety_checker=False)
            pipeline = pipeline_class.from_single_file(model["path"], **kwargs)
        else:
            if model.get("variant"):
                kwargs["variant"] = model["variant"]
            pipeline = pipeline_class.from_pretrained(model["path"], **kwargs)
        pipeline.set_progress_bar_config(disable=True)
        pipeline.enable_vae_slicing()
        pipeline.enable_vae_tiling()
        if gpu:
            if model["id"] in self.frugal:
                pipeline.enable_sequential_cpu_offload()
            elif model["family"] == "flux" or ResourceSettings(self.store).policy().level != "high":
                pipeline.enable_model_cpu_offload()
            else:
                pipeline.to("cuda")
        else:
            pipeline.to("cpu")
        context.check()
        self.pipeline = pipeline
        self.loaded_id = model["id"]
        return pipeline

    def generate(self, project_id, request, context):
        """Paint the pictures. A graphics card that is too full gets a second, slower try."""
        try:
            return self._generate(project_id, request, context)
        except (Cancelled, UserError):
            raise
        except Exception as exc:
            logger.exception("Generation failed")
            full = out_of_memory(exc)
            problem = reason(exc)
        # Outside the handler, because the error holds on to the memory it ran out of.
        self.unload()
        if full and request.model_id not in self.frugal and self._has_gpu():
            self.frugal.add(request.model_id)
            context.update(1, "The graphics card is full. Trying again with less memory…")
            try:
                return self._generate(project_id, request, context)
            except (Cancelled, UserError):
                raise
            except Exception as exc:
                logger.exception("Generation failed with less memory")
                full, problem = out_of_memory(exc), reason(exc)
            self.unload()
        if full:
            raise UserError(
                "This computer ran out of memory. Close other programs or use a smaller picture model, then try again."
            )
        raise UserError(f"This model could not make a picture. The reason: {problem}")

    @staticmethod
    def _has_gpu():
        # A failure can also come from PyTorch itself not being there.
        torch = sys.modules.get("torch")
        return bool(torch) and torch.cuda.is_available()

    def _generate(self, project_id, request, context):
        model = self.store.get("model", request.model_id)
        project = self.store.get("project", project_id)
        lora = self.store.get("model", request.lora_id) if request.lora_id else None
        validate_generation(project, model, lora)
        if not Path(model["path"]).exists():
            raise UserError("This model has moved. Import it again from its new location.")
        try:
            import diffusers
            import torch

            pipe = self._load(model, context)
            settings = generation_settings(model, request)
            if lora:
                context.update(3, "Applying LoRA…")
                lora_path = Path(lora["path"])
                try:
                    pipe.load_lora_weights(
                        str(lora_path.parent),
                        weight_name=lora_path.name,
                        adapter_name="selected",
                        local_files_only=True,
                        use_safetensors=True,
                    )
                    pipe.set_adapters(["selected"], adapter_weights=[request.lora_strength])
                except (KeyError, RuntimeError, ValueError) as exc:
                    if out_of_memory(exc):
                        raise
                    logger.exception("LoRA could not be applied")
                    raise UserError(
                        "This style add-on (LoRA) does not fit the picture model. Choose another one or none."
                    ) from exc
            initial_seed = request.seed if request.seed is not None else secrets.randbelow(2**32)
            output_ids = []
            for image_index in range(request.count):
                context.check()
                seed = (initial_seed + image_index) % 2**32
                start = time.monotonic()

                def on_step(pipeline, step, timestep, callback_kwargs, image_index=image_index):
                    context.check()
                    progress = (
                        5 + 90 * (image_index + (step + 1) / settings["num_inference_steps"]) / request.count
                    )
                    context.update(
                        progress,
                        "Painting your picture"
                        if request.count == 1
                        else f"Painting picture {image_index + 1} of {request.count}",
                    )
                    return callback_kwargs

                kwargs = {
                    **settings,
                    "prompt": request.prompt,
                    "generator": torch.Generator(device="cpu").manual_seed(seed),
                    "callback_on_step_end": on_step,
                }
                if model["family"] != "flux":
                    kwargs["negative_prompt"] = request.negative_prompt
                elif "schnell" in (model.get("repo") or model["name"]).lower():
                    kwargs["max_sequence_length"] = 256
                with torch.inference_mode():
                    result = pipe(**kwargs)
                context.check()
                if getattr(result, "nsfw_content_detected", None) and result.nsfw_content_detected[0]:
                    raise UserError(
                        "This model's built-in checker did not return an image. Try another prompt."
                    )
                output = ImageRepository(self.store).save(
                    project_id,
                    result.images[0],
                    {
                        "prompt": request.prompt,
                        "negative_prompt": request.negative_prompt,
                        "seed": seed,
                        "model_id": model["id"],
                        "model_name": model["name"],
                        "model_repo": model.get("repo"),
                        "model_revision": model.get("revision"),
                        "model_license": model["license"],
                        "model_path": model["path"],
                        "lora_id": request.lora_id,
                        "lora_name": lora["name"] if lora else None,
                        "lora_strength": request.lora_strength if lora else None,
                        "seconds": round(time.monotonic() - start, 2),
                        "settings": settings,
                        "request": request.model_dump(),
                        "engine": "diffusers",
                        "engine_version": diffusers.__version__,
                        "torch_version": torch.__version__,
                        "device": "cuda" if torch.cuda.is_available() else "cpu",
                        **getattr(context, "provenance", {}),
                    },
                )
                output_ids.append(output["id"])
                context.update(
                    5 + 94 * (image_index + 1) / request.count,
                    "Saving to your project…",
                    output_ids=output_ids,
                )
            return {"output_ids": output_ids}
        finally:
            if lora and self.pipeline:
                try:
                    self.pipeline.unload_lora_weights()
                except Exception:
                    self.unload()
