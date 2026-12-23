"""One request sets up an image project that is ready for a prompt.

Small local models are unreliable at chaining search, inspect, import, create and configure. This
tool does the whole chain itself, so the model only has to call it. It uses a pinned, tested model
unless the person asked for a certain one or a certain look.
"""

import json
import logging
import re
from pathlib import Path
from typing import Literal

from huggingface_hub import HfApi
from pydantic import Field

from servus.core.config import Cancelled, UserError
from servus.modules.assistant.schemas import Args, ModelSearch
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
STARTER_TITLES = {item["title"] for item in IMAGE_STARTERS.values()}
# Words that say nothing about which picture model is wanted, so the tested one is right.
PLAIN_IMAGE_WORDS = re.compile(
    r"\b(?:a|an|the|good|best|small|new|model|models|ai|for|to|make|making|create|generate|generating|"
    r"generation|generator|image|images|picture|pictures|photo|photos|text|anime|art|stable|diffusion|"
    r"of|characters?|drawing|from|hugging|face|huggingface|download|project|any|suitable|default)\b"
)
# The repositories LoRA makers name as the model their work was made for.
LORA_BASES = {
    "sd": ("runwayml/stable-diffusion-v1-5", "stable-diffusion-v1-5/stable-diffusion-v1-5"),
    "sdxl": ("stabilityai/stable-diffusion-xl-base-1.0",),
    "flux": ("black-forest-labs/FLUX.1-dev", "black-forest-labs/FLUX.1-schnell"),
}


class SetupImageProject(Args):
    name: str = Field(default="", max_length=80, description="Project name. Optional.")
    style: Literal["general", "anime"] = Field(
        default="general", description="anime for anime, manga or cartoon characters; otherwise general."
    )
    model: str = Field(
        default="",
        max_length=300,
        description="Only when the person named a model, its link or a special look such as 'pixel art'. "
        "Leave out otherwise; a tested model is chosen.",
    )
    lora: str = Field(
        default="",
        max_length=120,
        description="Only when the person asked for a LoRA: its style in one or two words, e.g. 'watercolor'.",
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


def repository_in(what):
    """The Hugging Face repository or link written in a request, if there is one."""
    match = re.search(r"(?:https://huggingface\.co/)?([\w.-]+/[\w.-]+)(?:/(?:blob|resolve|tree)/\S+)?", what)
    return match.group(0) if match else None


def graphics_memory(tools):
    return (tools.insights.hardware.profile().get("gpu") or {}).get("total_bytes")


def starter_import(item):
    return HubImport(
        source=starter_source(item), filename=item["filename"], kind="model", family=item["family"]
    )


def plain_wish(what):
    """What is left of a wish without the words that fit every picture model."""
    return PLAIN_IMAGE_WORDS.sub("", what.lower()).strip(" ,.-")


def find_image_model(tools, what, style="general"):
    """What to download for a wish. Returns the import and a title for it."""
    gpu = graphics_memory(tools)
    source = repository_in(what)
    if source:
        return HubImport(source=source), source.removeprefix("https://huggingface.co/")
    if plain_wish(what):
        for row in tools.search(ModelSearch(query=what[:120], type="image"), None)["results"][:5]:
            try:
                details = tools.library.inspect(row["id"])
            except UserError:
                continue
            # The bigger families need a graphics card; without one they never finish a picture.
            runs = details["family"] == "sd" or (gpu or 0) >= 7.5 * GIB
            if details["supported"] and not details["gated"] and runs:
                return HubImport(source=row["id"]), row["id"]
    item = choose_starter("anime" if "anime" in what.lower() else style, gpu)
    return starter_import(item), item["title"]


def installed_model(tools, what):
    """A model that is already here and goes by this name."""
    wanted = what.strip().casefold().removeprefix("https://huggingface.co/")
    for row in tools.store.list("model"):
        repo = (row.get("repo") or "").casefold()
        names = {row["name"].casefold(), repo, repo.split("/")[-1]}
        if wanted and row.get("kind") == "model" and wanted in names and Path(row.get("path") or "").exists():
            return row
    return None


def find_lora(tools, wish, family):
    """The most used LoRA of a style that was made for this model family."""
    words = [word for word in re.findall(r"[a-z0-9]+", wish.lower()) if word not in {"lora", "style", "a"}]
    for query in dict.fromkeys([" ".join(words), *words]):
        for base in LORA_BASES.get(family, ()):
            for row in HfApi().list_models(
                search=query, filter=f"base_model:adapter:{base}", sort="downloads", limit=4
            ):
                if "control" in row.id.lower():
                    continue
                try:
                    details = tools.library.inspect(row.id)
                except UserError:
                    continue
                if details["checkpoints"] and not details["gated"]:
                    return HubImport(
                        source=row.id, filename=details["checkpoints"][0], kind="lora", family=family
                    )
    raise UserError(f"No LoRA for “{wish}” was found that fits this model.")


ANIME = re.compile(
    r"anim[eé]|manga|cartoon|chibi|waifu|rajzfilm|аниме|манга|动漫|动画|二次元|एनीमे|أنمي|انمي|অ্যানিম|اینیم|انیم",
    re.I,
)


def wants_anime(tools, actor):
    """Small models like to pick anime unasked. It counts only when the person mentioned it."""
    if actor.get("source") != "assistant":
        return True
    return any(
        ANIME.search(message.get("content") or "")
        for message in tools.chats.get(actor["chat_id"])["messages"]
        if message["role"] == "user"
    )


def person_wrote(tools, actor, text):
    """Whether the person or an earlier result named something. Small models invent links and wishes."""
    if actor.get("source") != "assistant":
        return True
    seen = []
    for message in tools.chats.get(actor["chat_id"])["messages"]:
        if message["role"] == "user":
            seen.append(message.get("content") or "")
        seen.extend(json.dumps(action.get("result"), default=str) for action in message.get("actions") or [])
    return bool(text) and text.casefold() in " ".join(seen).casefold()


def named_in_chat(tools, actor, source):
    repo = "/".join(source.strip().removeprefix("https://huggingface.co/").strip("/").split("/")[:2])
    return person_wrote(tools, actor, repo)


def register_image_setup(tools):
    def setup(request, actor):
        lora_source, lora_wish = request.lora_source, request.lora.strip()
        style = request.style if wants_anime(tools, actor) else "general"
        skipped = None
        if lora_source and not named_in_chat(tools, actor, lora_source):
            lora_source = None
            skipped = "No LoRA was added, because none was named. Give its Hugging Face link to add one."
        if lora_wish and not person_wrote(tools, actor, "lora"):
            lora_wish = ""
        wanted = request.model.strip()
        invented = repository_in(wanted)
        if invented and not named_in_chat(tools, actor, invented):
            wanted = re.sub(r"[/_.-]+", " ", invented.removeprefix("https://huggingface.co/"))
        rest = re.findall(r"\w{3,}", plain_wish(wanted))
        look_named = any(person_wrote(tools, actor, word) for word in rest) and not repository_in(wanted)
        name = request.name.strip() or ("Anime images" if style == "anime" else "My images")

        def work(context):
            context.update(1, "Choosing an image model")
            model = installed_model(tools, request.model)
            if model:
                title = model["name"]
            else:
                source, title = find_image_model(tools, wanted, style)
                context.update(2, f"Downloading {title}")
                # Already installed models are returned at once; a download reports its own progress.
                model = tools.library.import_hub(source, context)
            style_note = (
                "This computer has no graphics card with 8 GB, so it got the general model instead of the "
                "anime one. Writing 'anime style' in the prompt helps."
                if style == "anime" and title == IMAGE_STARTERS[("sd", "general")]["title"]
                else None
            )
            lora, lora_note = None, skipped
            # A look without a model of its own, such as pixel art, comes from a LoRA on the tested model.
            look = lora_wish or (wanted if title in STARTER_TITLES and look_named and not lora_source else "")
            if lora_source or look:
                try:
                    context.update(90, "Adding the LoRA")
                    lora = tools.library.import_hub(
                        HubImport(source=lora_source, filename=request.lora_filename, kind="lora")
                        if lora_source
                        else find_lora(tools, look, model["family"]),
                        context,
                    )
                except Cancelled:
                    raise
                except UserError as exc:
                    lora_note = f"The LoRA was not added: {exc}" if lora_source or lora_wish else skipped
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
                "project": {"id": project["id"], "name": project["name"]},
                "model": title,
                "lora": lora["name"] if lora else None,
                "note": " ".join(note for note in (style_note, lora_note) if note) or None,
                "message": f"Finished. The project '{project['name']}' is ready and uses the image model {title}. "
                "The user already sees a button that opens it. Tell them only: open it, write what you want to "
                "see and press Make picture. Do not write a link.",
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
