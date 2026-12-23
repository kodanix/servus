"""One request sets up an image project that is ready for a prompt.

Small local models are unreliable at chaining search, inspect, import, create and configure. This
tool does the whole chain itself with pinned, tested models, so the model only has to call it.
"""

import json
import logging
from typing import Literal

from pydantic import Field

from servus.core.config import Cancelled, UserError
from servus.modules.assistant.schemas import Args
from servus.modules.images.schemas import DraftRequest
from servus.modules.models.schemas import HubImport
from servus.modules.projects.schemas import ProjectCreate

logger = logging.getLogger(__name__)
GIB = 1024**3

# Pinned to exact revisions and single-file weights. SDXL needs a graphics card with 8 GB or more.
IMAGE_STARTERS = {
    ("sdxl", "general"): {
        "repo": "stabilityai/stable-diffusion-xl-base-1.0",
        "revision": "462165984030d82259a11f4367a4eed129e94a7b",
        "filename": "sd_xl_base_1.0.safetensors",
        "size_bytes": 6938078334,
        "family": "sdxl",
        "title": "Stable Diffusion XL",
    },
    ("sdxl", "anime"): {
        "repo": "cagliostrolab/animagine-xl-4.0",
        "revision": "2b7c1b397761bf5bd3cc42e5b39ec99314a75a96",
        "filename": "animagine-xl-4.0-opt.safetensors",
        "size_bytes": 6938350040,
        "family": "sdxl",
        "title": "Animagine XL 4.0",
    },
    ("sd", "general"): {
        "repo": "stable-diffusion-v1-5/stable-diffusion-v1-5",
        "revision": "451f4fe16113bff5a5d2269ed5ad43b0592e9a14",
        "filename": "v1-5-pruned-emaonly.safetensors",
        "size_bytes": 4265146304,
        "family": "sd",
        "title": "Stable Diffusion 1.5",
    },
}


class SetupImageProject(Args):
    name: str = Field(default="", max_length=80, description="Project name. Optional.")
    style: Literal["general", "anime"] = Field(
        default="general", description="anime for anime, manga or cartoon characters; otherwise general."
    )
    lora_source: str | None = Field(
        default=None,
        max_length=500,
        description="Only a real Hugging Face LoRA link or repository the person gave or search_models "
        "returned. Never invent one; leave out otherwise.",
    )
    lora_filename: str | None = Field(default=None, max_length=500)


def choose_starter(style, gpu_bytes):
    """The strongest pinned model this computer can run, in the wanted style when one exists."""
    tier = "sdxl" if (gpu_bytes or 0) >= 7.5 * GIB else "sd"
    return IMAGE_STARTERS.get((tier, style)) or IMAGE_STARTERS[(tier, "general")]


def starter_source(item):
    return f"https://huggingface.co/{item['repo']}/tree/{item['revision']}"


def starter_choices(gpu_bytes, installed):
    """What the app offers as one-click picture models on this computer."""
    choices = {}
    for style in ("general", "anime"):
        item = choose_starter(style, gpu_bytes)
        choices[item["repo"]] = {
            **{key: item[key] for key in ("repo", "filename", "size_bytes", "family", "title")},
            "source": starter_source(item),
            "style": "anime" if item is IMAGE_STARTERS.get(("sdxl", "anime")) else "general",
            "installed_id": next((row["id"] for row in installed if row.get("repo") == item["repo"]), None),
        }
    return list(choices.values())


def named_in_chat(tools, actor, source):
    """Small models invent links. A LoRA is used only when the person or an earlier result named it."""
    if actor.get("source") != "assistant":
        return True
    repo = "/".join(source.strip().removeprefix("https://huggingface.co/").strip("/").split("/")[:2])
    seen = []
    for message in tools.chats.get(actor["chat_id"])["messages"]:
        if message["role"] == "user":
            seen.append(message.get("content") or "")
        seen.extend(json.dumps(action.get("result"), default=str) for action in message.get("actions") or [])
    return bool(repo) and repo.casefold() in " ".join(seen).casefold()


def register_image_setup(tools):
    def setup(request, actor):
        lora_source = request.lora_source
        skipped = None
        if lora_source and not named_in_chat(tools, actor, lora_source):
            lora_source = None
            skipped = "No LoRA was added, because none was named. Give its Hugging Face link to add one."
        gpu = (tools.insights.hardware.profile().get("gpu") or {}).get("total_bytes")
        starter = choose_starter(request.style, gpu)
        name = request.name.strip() or ("Anime images" if request.style == "anime" else "My images")
        style_note = (
            "This computer has no graphics card with 8 GB, so it got the general model instead of the "
            "anime one. Writing 'anime style' in the prompt helps."
            if request.style == "anime" and starter["family"] != "sdxl"
            else None
        )

        def work(context):
            context.update(1, f"Getting {starter['title']} ({starter['size_bytes'] / 1e9:.1f} GB)")
            # Already installed models are returned at once; a download reports its own progress.
            model = tools.library.import_hub(
                HubImport(
                    source=starter_source(starter),
                    filename=starter["filename"],
                    kind="model",
                    family=starter["family"],
                ),
                context,
            )
            lora, lora_note = None, skipped
            if lora_source:
                try:
                    context.update(90, "Adding the LoRA")
                    lora = tools.library.import_hub(
                        HubImport(source=lora_source, filename=request.lora_filename, kind="lora"),
                        context,
                    )
                except Cancelled:
                    raise
                except UserError as exc:
                    lora_note = f"The LoRA was not added: {exc}"
                except Exception:
                    # A LoRA link that does not exist must not undo the rest of the setup.
                    logger.exception("Optional LoRA import failed during image project setup")
                    lora_note = "The LoRA was not added: its link could not be opened."
            context.update(95, "Creating the project")
            with tools.jobs.lock:
                project = next(
                    (
                        row
                        for row in tools.store.list("project")
                        if row["name"].casefold() == name.casefold()
                        and not row.get("archived")
                        and row.get("template_id", "text-to-image") == "text-to-image"
                    ),
                    None,
                ) or tools.projects.create(ProjectCreate(name=name, template_id="text-to-image"))
            settings = DraftRequest(model_id=model["id"], prompt="", lora_id=lora["id"] if lora else None)
            try:
                tools.generation.configure(project["id"], settings)
            except UserError as exc:
                if not lora:
                    raise
                # A LoRA made for another model family must not undo the whole setup.
                lora_note, lora = f"The LoRA does not fit this model and was left out: {exc}", None
                tools.generation.configure(project["id"], DraftRequest(model_id=model["id"], prompt=""))
            return {
                "ready": True,
                "project_id": project["id"],
                "project_name": project["name"],
                "model": starter["title"],
                "lora": lora["name"] if lora else None,
                "note": " ".join(note for note in (style_note, lora_note) if note) or None,
                "message": f"Finished. The project '{project['name']}' is ready: open Projects, choose it, "
                "type a prompt and press Generate. Tell the person exactly this; nothing else is needed.",
            }

        return tools.jobs.submit("image-setup", "Setting up an image project", work)

    tools.add(
        "setup_image_project",
        "Do everything for a text-to-image project in one step: download a tested image model that suits "
        "this computer, create the project and select the model, so the person only has to type a prompt. "
        "Use this whenever someone wants to make, generate or create images, pictures, art or characters "
        "and has no ready project. Needs no other tool and no questions first. Returns a job.",
        SetupImageProject,
        setup,
        mutates=True,
    )
