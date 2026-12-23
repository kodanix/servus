"""The short list of tools a chat uses most, each finishing a whole wish in one call.

A small local model is good at choosing one clear tool and poor at chaining five. So one call here
finds, picks and downloads a model, or makes a finished spreadsheet. The detailed tools stay
available behind more_tools.
"""

import logging
import re
import time
from pathlib import Path
from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, WithJsonSchema, field_validator

from servus.core.config import UserError
from servus.modules.assistant.help import help_for
from servus.modules.assistant.image_setup import (
    SetupImageProject,
    find_image_model,
    graphics_memory,
    repository_in,
    small_image_model,
    suits,
)
from servus.modules.assistant.schemas import Args, ModelSearch
from servus.modules.assistant.session import MAX_JOB_WAIT, wait_job
from servus.modules.assistant.tools import search_words
from servus.modules.chat.schemas import HubModel
from servus.modules.files.calculator import calculate
from servus.modules.images.schemas import GenerateRequest
from servus.modules.projects.schemas import ProjectCreate
from servus.runtime.recovery import import_payload

logger = logging.getLogger(__name__)

# Small models name a project rightly more often than they choose its kind, so the name decides too.
PICTURES = re.compile(
    r"image|picture|photo|\bart\b|artwork|paint|draw|anime|manga|character|portrait|illustration|txt2img|"
    r"wallpaper|kép|rajz|fotó|imagen|imagem|bild|картин|изображ|图|画",
    re.I,
)
# What small models write in an argument they should have left out.
NOTHING = re.compile(r"(?i)(?:none|null|no|n/?a|default|any|auto)?")
VOICES = re.compile(r"text[- ]to[- ]speech|\btts\b|\bvoices?\b|read(?:ing)? aloud|supertonic", re.I)
SPEECH = re.compile(r"whisper|speech[- ]to[- ]text|speech recognition|transcri|dictat|voice typing", re.I)


def fits_request(what, repo):
    """Whether a search result has anything to do with the request. Search also returns distant relatives."""
    words = [
        word for word in search_words(what) if word not in {"abliterated", "unfiltered", "without", "filter"}
    ]
    return not words or any(word in repo.lower() for word in words)


class DownloadModel(Args):
    what: str = Field(
        min_length=2,
        max_length=300,
        description="What kind of model, e.g. 'small coding model', or an exact owner/name or link the user gave",
    )
    kind: Literal["chat", "image"] = Field(default="chat", description="image for picture models")


class MakeProject(Args):
    kind: Literal["general", "image_generator"] = Field(
        description="image_generator only if it should make images, pictures, art or characters; "
        "general for notes, school, work, code and everything else"
    )
    name: str = Field(min_length=1, max_length=80, description="A short name")
    model: str = Field(
        default="",
        max_length=300,
        description="Only when the user named a model, its link or a special look such as 'pixel art'",
    )
    lora: str = Field(
        default="", max_length=120, description="Only when the user asked for a LoRA: its style or link"
    )


class CreateImage(Args):
    prompt: str = Field(
        min_length=1, max_length=4000, description="What the picture shows, in English, with details"
    )
    shape: Literal["square", "portrait", "landscape"] = "square"
    count: int = Field(default=1, ge=1, le=4)

    @field_validator("prompt")
    @classmethod
    def real_prompt(cls, value):
        if re.match(
            r"(?i)\W*(?:a |the )?(?:detailed )?description (?:of|in)\b.*(?:image|picture|english)", value
        ):
            raise ValueError(
                "Write what the picture really shows. Choose something nice if the user did not say."
            )
        return value


# Both shapes models write are accepted; the prompt shows only the shorter one.
Rows = Annotated[list[Any], WithJsonSchema({"type": "array", "items": {"type": "array", "items": {}}})]


class CreateSpreadsheet(Args):
    name: str = Field(max_length=160, description="File name")
    columns: list[str] = Field(min_length=1, max_length=80)
    rows: Rows = Field(
        max_length=20000,
        description="One list per row, in column order. Numbers as numbers. A cell may be a formula such as =B2*C2.",
    )
    total: bool = Field(default=False, description="Add a total row")
    chart: Literal["none", "bar", "line", "pie"] = "none"


class EditSpreadsheet(Args):
    name: str = Field(max_length=200, description="File name")
    cells: dict[str, Any] = Field(
        default_factory=dict, max_length=2000, description='Cells to change, e.g. {"B2": 5, "C2": "=B2*2"}'
    )
    add_rows: Rows = Field(default_factory=list, max_length=5000, description="New rows, in column order")
    sheet: str | None = Field(default=None, max_length=31)


class CreateDocument(Args):
    name: str = Field(max_length=160, description="File name")
    format: Literal["docx", "pdf", "md", "txt"] | None = None
    content: str = Field(min_length=1, max_length=400_000, description="The complete text, in Markdown")


class Slide(BaseModel):
    title: str = Field(max_length=200)
    points: list[str] = Field(default_factory=list, max_length=30)
    notes: str = Field(default="", max_length=4000, description="What to say. Optional.")

    @field_validator("points", mode="before")
    @classmethod
    def as_list(cls, value):
        return [line for line in value.splitlines() if line.strip()] if isinstance(value, str) else value


class CreatePresentation(Args):
    name: str = Field(max_length=160, description="File name")
    slides: list[Slide] = Field(
        min_length=1,
        max_length=60,
        description="One entry per slide, each with its own title and 3 to 5 points",
    )
    single_slide: bool = Field(default=False, description="Only when exactly one slide is wanted")


class CreateSpeech(Args):
    text: str = Field(min_length=1, max_length=40_000, description="The words to say, complete")
    name: str = Field(default="", max_length=160, description="File name")
    voice: Literal["female", "male"] | None = None


class ReadFile(Args):
    name: str = Field(min_length=1, max_length=200, description="File name")
    part: int = Field(default=1, ge=1, le=10_000, description="For long files: which part")


class Calculate(Args):
    expression: str = Field(min_length=1, max_length=4000, description="e.g. 1250*1.27 or mean([3,4,8])")


class ListLibrary(Args):
    kind: Literal["projects", "models", "files"]


class ComputerFiles(Args):
    action: Literal["list", "read", "write", "copy", "move", "zip", "new_folder"]
    path: str = Field(min_length=1, max_length=1000, description="Full path")
    to: str | None = Field(
        default=None, max_length=1000, description="Full path of the result, for copy, move and zip"
    )
    text: str | None = Field(default=None, max_length=200_000, description="Text to write")


class Remember(Args):
    fact: str = Field(min_length=2, max_length=300)


class HelpTopic(Args):
    question: str = Field(min_length=2, max_length=300, description="In English")


def register_chat_tools(tools, files, memories):
    def chat_of(actor):
        return actor.get("chat_id")

    def made(record):
        # The person sees the file as a card; the model only needs to know that it exists.
        return {
            "file": record,
            "message": f"Saved as {record['name']}. The user can open it right here in the chat.",
        }

    # Models

    def find_chat_model(what):
        source = repository_in(what)
        if source:
            try:
                return source, tools.gguf_choice(source)
            except UserError as exc:
                if "too large" in str(exc):
                    raise
                what = re.sub(r"[/_.-]+", " ", source)
        # The project offers models without a content filter first, and any other as second best.
        others = []
        for query in (f"{what} abliterated", what):
            for row in tools.search(ModelSearch(query=query[:120], type="text"), None)["results"]:
                if not fits_request(what, row["id"]):
                    others.append(row["id"])
                    continue
                try:
                    return row["id"], tools.gguf_choice(row["id"])
                except UserError:
                    continue
        if others:
            raise UserError(
                f"Nothing on Hugging Face is named like “{what}”. "
                f"The closest are: {', '.join(dict.fromkeys(others[:4]))}"
            )
        raise UserError(f"No model for “{what}” that runs on this computer was found on Hugging Face.")

    def download_speech():
        def work(context):
            if not tools.dictation.ready():
                tools.dictation.install(context)
            return {
                "name": tools.dictation.model.title,
                "message": "Downloaded and ready. The user can now talk instead of typing: "
                "the microphone is in the message field. read_file also writes down what is said in sound files.",
            }

        job = tools.jobs.submit("dictation-setup", "Downloading Whisper", work, lane="download")
        tools.dictation.setup_job_id = job["id"]
        return job

    def download_voices():
        def work(context):
            if not tools.speaking.ready():
                tools.speaking.install(context)
            return {
                "name": "Supertonic 3",
                "message": "Downloaded and ready. Servus can now read texts aloud: with create_speech, or with "
                "the speaker button under every answer.",
            }

        job = tools.jobs.submit("speaking-setup", "Getting the voices", work, lane="download")
        tools.speaking.setup_job_id = job["id"]
        return job

    def download_model(request, actor):
        if SPEECH.search(request.what):
            return download_speech()
        if VOICES.search(request.what):
            return download_voices()
        if request.kind == "chat":
            source, filename = find_chat_model(request.what)
            wanted, service, job = (
                HubModel(source=source, filename=filename),
                tools.text_models,
                "text-download",
            )
        else:
            wanted, service, job = find_image_model(tools, request.what)[0], tools.library, "download"
        name = "/".join(wanted.source.removeprefix("https://huggingface.co/").split("/")[:2])

        def work(context):
            model = service.import_hub(wanted, context)
            place = (
                "The user can choose it at the top of a chat."
                if request.kind == "chat"
                else "It is ready for create_image and for projects."
            )
            return {
                "id": model["id"],
                "name": model["name"],
                "repo": model.get("repo") or name,
                "size_gb": round((model.get("size_bytes") or 0) / 1e9, 1) or None,
                "message": f"Downloaded and ready. {place}",
            }

        return tools.jobs.submit(job, f"Downloading {name}", work, payload=import_payload(wanted))

    # Pictures

    def installed_image_models():
        """The installed models. First those that suit this computer, and among them the one somebody
        added last: they want to see it at work."""
        gpu = graphics_memory(tools)
        return sorted(
            (
                row
                for row in tools.store.list("model")
                if row.get("kind") == "model" and Path(row.get("path") or "").exists()
            ),
            key=lambda row: (suits(row.get("family"), gpu), row.get("created_at") or ""),
            reverse=True,
        )

    def paint(project, models, request, context):
        """The first of these models that makes the picture, and what the others said."""
        problems = []
        for model in models:
            if callable(model):
                model = model()
            if any(model["id"] == failed["id"] for failed, _ in problems):
                continue
            context.update(5, "Painting your picture")
            try:
                with tools.jobs.child_scope(context.record["id"]):
                    job = tools.generation.start(
                        project["id"],
                        GenerateRequest(
                            model_id=model["id"],
                            prompt=request.prompt,
                            aspect=request.shape,
                            count=request.count,
                        ),
                    )
                return (
                    wait_job(job["id"], context, time.monotonic() + MAX_JOB_WAIT)["result"],
                    model,
                    problems,
                )
            except UserError as exc:
                logger.warning("%s could not paint: %s", model["name"], exc)
                problems.append((model, str(exc)))
        raise UserError(" ".join(dict.fromkeys(problem for _, problem in problems)))

    def create_image(request, actor):
        def work(context):
            def fetch(what):
                wanted, title = what
                context.update(1, f"Downloading {title}")
                return tools.library.import_hub(wanted, context)

            installed = installed_image_models()
            # A model that does not work on this computer is no reason to give up: another one here,
            # and at last the small tested one, which runs almost everywhere.
            models = installed[:2] or [lambda: fetch(find_image_model(tools, ""))]
            models.append(lambda: fetch(small_image_model()))
            with tools.jobs.lock:
                project = next(
                    (
                        row
                        for row in tools.store.list("project")
                        if row["name"] == "Chat pictures" and not row.get("archived")
                    ),
                    None,
                ) or tools.projects.create(ProjectCreate(name="Chat pictures", template_id="text-to-image"))
            result, model, problems = paint(project, models, request, context)
            note = "".join(f" {failed['name']} did not work: {why}" for failed, why in problems)
            return {
                "images": result["output_ids"],
                "project_id": project["id"],
                "model": model["name"],
                "message": "The picture is ready and already visible to the user in this chat. Do not write a "
                "link to it, and leave out all IDs." + note,
            }

        return tools.jobs.submit("create-image", "Making a picture", work, lane="preparation")

    # Projects

    def make_project(request, actor):
        # "text_to_image_generator" is how small models write names; people read "Text to image generator".
        name = re.sub(r"[_\s]+", " ", request.name).strip() or "My project"
        name = name[0].upper() + name[1:]
        model, lora = (
            "" if NOTHING.fullmatch(text.strip()) else text for text in (request.model, request.lora)
        )
        if not lora and re.search(r"\blora\b", model, re.I):
            model, lora = "", model
        moving = re.search(r"video|film|music|audio", name, re.I)
        if not moving and (PICTURES.search(name) or model or lora):
            kind = "image_generator"
        else:
            kind = "general" if moving else request.kind
        if kind == "general":
            project = tools.projects.create(ProjectCreate(name=name, template_id="custom"))
            return {
                "project": {"id": project["id"], "name": project["name"]},
                "message": f"The project '{project['name']}' is made. It is empty: a place for files, notes and "
                "automations. The user already sees a button that opens it. Do not write a link."
                + (" Say honestly that Servus cannot make videos or music yet." if moving else ""),
            }
        link = repository_in(lora)
        return tools.tools["setup_image_project"].handler(
            SetupImageProject(
                name=name,
                model=model,
                lora="" if link else lora,
                lora_source=link,
            ),
            actor,
        )

    # Files

    def create_spreadsheet(request, actor):
        saved = made(
            files.spreadsheet(
                request.name,
                request.columns,
                request.rows,
                total=request.total,
                chart=request.chart,
                chat_id=chat_of(actor),
            )
        )
        # Exact sums from Servus: a small model asked for a total otherwise makes one up.
        rows = files.contents(saved["file"]["id"])["tables"][0]["rows"]
        return {**saved, "last_row": rows[-1], "rows": len(rows) - 1}

    def edit_spreadsheet(request, actor):
        record = files.find(request.name, chat_of(actor), "spreadsheet")
        saved = files.edit_spreadsheet(
            record, sheet=request.sheet, cells=request.cells, rows=request.add_rows
        )
        # The changed table lets the model check its own work and report what is really there.
        return {**made(saved), "now": files.describe(saved["id"], characters=1200)["sheets"][:1]}

    def create_document(request, actor):
        return made(files.document(request.name, request.content, request.format, chat_id=chat_of(actor)))

    def create_presentation(request, actor):
        slides = [slide.model_dump() for slide in request.slides]
        # Small models put a whole presentation on one slide, or send only the titles.
        if len(slides) == 1 and not request.single_slide:
            # Naming the slides it should write is what gets a small model out of this.
            topics = "; ".join(slides[0]["points"][:12]) or "the parts of the topic"
            raise UserError(
                f"This has only 1 slide. Make each of these its own slide, with 3 to 5 points that explain it: {topics}"
            )
        if len(slides) > 1 and not any(slide["points"] or slide["notes"] for slide in slides):
            raise UserError("The slides are empty. Give every slide 3 to 5 points.")
        return {
            **made(files.presentation(request.name, slides, chat_id=chat_of(actor))),
            "slides": len(slides),
        }

    def create_speech(request, actor):
        voice = {"female": "F1", "male": "M1"}.get(request.voice)

        def work(context):
            saved = tools.speaking.save(
                request.text, request.name, context, voice=voice, chat_id=chat_of(actor)
            )
            return {**made(saved["file"]), "seconds": saved["seconds"]}

        return tools.jobs.submit("speech-file", "Making a sound file", work)

    def read_file(request, actor):
        record = files.find(request.name, chat_of(actor))
        if record["kind"] == "audio" and record.get("transcript") is None:

            def work(context):
                files.transcribe(record["id"], context)
                return files.describe(record["id"], part=request.part)

            return tools.jobs.submit("transcription", f"Listening to {record['name']}", work)
        return files.describe(record["id"], part=request.part)

    # Everything else

    def list_library(request, actor):
        if request.kind == "projects":
            rows = [row for row in tools.store.list("project") if not row.get("archived")]
            return {"projects": [{"id": row["id"], "name": row["name"]} for row in rows[:60]]}
        if request.kind == "files":
            return {"files": [{"name": row["name"], "kind": row["kind"]} for row in files.list()[:60]]}
        return {
            "models": [
                {"id": row["id"], "name": row["name"], "type": kind}
                for kind, record in (("chat", "text_model"), ("image", "model"))
                for row in tools.store.list(record)
            ][:60]
        }

    names = {
        "list": "folder_list",
        "read": "folder_read_text",
        "write": "folder_write_text",
        "copy": "folder_copy",
        "move": "folder_move",
        "zip": "folder_zip",
        "new_folder": "folder_create",
    }

    def computer_files(request, actor):
        tool = tools.tools[names[request.action]]
        if request.action in {"copy", "move"}:
            if not request.to:
                raise UserError("Say where it should go: put the full path of the result in `to`.")
            values = {"source": request.path, "destination": request.to}
        elif request.action == "zip":
            values = {"path": request.path, "destination": request.to}
        elif request.action == "write":
            values = {"path": request.path, "text": request.text or ""}
        else:
            values = {"path": request.path}
        return tool.handler(tool.schema.model_validate(values), actor)

    def remember(request, actor):
        return {"remembered": memories.add(request.fact)["text"]}

    for name, description, schema, handler, options in (
        (
            "download_model",
            "Find an AI model on Hugging Face and download it into Servus. Does everything in one step.",
            DownloadModel,
            download_model,
            {"mutates": True, "network": True},
        ),
        (
            "make_project",
            "Make a project or an image generator. Use when the user asks for a project, or for something "
            "that generates images. For images it also finds the AI model on the internet and downloads it, so "
            "the user only has to write prompts.",
            MakeProject,
            make_project,
            {"mutates": True},
        ),
        (
            "create_image",
            "Paint one picture of something the user described. Not for projects or generators.",
            CreateImage,
            create_image,
            {"mutates": True},
        ),
        (
            "create_spreadsheet",
            "Make an Excel file (.xlsx).",
            CreateSpreadsheet,
            create_spreadsheet,
            {"mutates": True},
        ),
        (
            "edit_spreadsheet",
            "Change an existing Excel or CSV file.",
            EditSpreadsheet,
            edit_spreadsheet,
            {"mutates": True},
        ),
        (
            "create_document",
            "Make a Word, PDF or text file. Only when the user wants a file; otherwise write the text in your answer.",
            CreateDocument,
            create_document,
            {"mutates": True},
        ),
        (
            "create_presentation",
            "Make a PowerPoint file (.pptx).",
            CreatePresentation,
            create_presentation,
            {"mutates": True},
        ),
        (
            "create_speech",
            "Read a text aloud and save it as a sound file (.mp3).",
            CreateSpeech,
            create_speech,
            {"mutates": True},
        ),
        (
            "read_file",
            "Read a file the user attached or that you made: Excel, CSV, Word, PowerPoint, PDF, text, picture, "
            "or a sound recording, which it writes down as text.",
            ReadFile,
            read_file,
            {},
        ),
        (
            "calculate",
            "Work out a calculation exactly.",
            Calculate,
            lambda r, a: {"result": calculate(r.expression)},
            {},
        ),
        (
            "list_library",
            "List the user's projects, AI models or files in Servus.",
            ListLibrary,
            list_library,
            {},
        ),
        (
            "computer_files",
            "Work with files and folders on this computer. Servus asks the user for permission first. "
            "Never deletes or overwrites.",
            ComputerFiles,
            computer_files,
            {"mutates": True},
        ),
        (
            "servus_help",
            "Look up how something in the Servus app works. Use when the user asks how to do something in Servus.",
            HelpTopic,
            lambda r, a: help_for(r.question),
            {},
        ),
        (
            "remember",
            "Remember a fact about the user for all future chats, when they ask you to.",
            Remember,
            remember,
            {"mutates": True},
        ),
    ):
        tools.add(name, description, schema, handler, **options)
