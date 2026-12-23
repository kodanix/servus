"""One validated, auditable application tool catalogue shared by chat and MCP."""

import hashlib
import json
import logging
import re
import threading
from datetime import UTC, datetime, timedelta

from huggingface_hub import HfApi
from pydantic import ValidationError

from servus.core.config import OutcomeUnknown, UserError
from servus.core.identity import now, uid
from servus.infrastructure.huggingface.source import parse_source
from servus.modules.assistant.registry import Tool, register_tools
from servus.modules.automation.schemas import Workflow
from servus.modules.chat.schemas import HubModel, LocalModel
from servus.modules.models.organization import organize_model
from servus.modules.models.schemas import HubImport, LocalImport
from servus.modules.projects.schemas import ProjectCreate, ProjectUpdate
from servus.modules.training.schemas import CaptionUpdate, DatasetCreate

logger = logging.getLogger(__name__)


def size_display(value):
    if value is None:
        return "Unknown"
    return f"{value / 10**9:.2f} GB ({value / 1024**3:.2f} GiB)"


SEARCH_FILLER = {
    "a", "an", "the", "and", "or", "for", "on", "in", "of", "to", "with", "me", "my", "good", "best", "great",
    "nice", "new", "newest", "latest", "small", "smaller", "tiny", "little", "big", "large", "fast", "free",
    "local", "open", "source", "model", "models", "llm", "ai", "hugging", "face", "huggingface", "hf", "gguf",
    "download", "find", "search", "please", "that", "can", "run", "some", "one", "text", "image", "chat",
}  # fmt: skip
IMAGE_WORDS = {
    "image", "images", "picture", "pictures", "photo", "photos", "art", "anime", "drawing", "diffusion",
    "sdxl", "sd", "flux", "lora", "illustration", "realistic", "portrait", "txt2img",
}  # fmt: skip
SEARCH_SYNONYMS = {"coding": "coder", "code": "coder", "programming": "coder", "uncensored": "abliterated"}


def search_words(text):
    """The words of a request that can be part of a model's name."""
    words = [word for word in re.findall(r"[\w.\-]+", text.lower()) if word not in SEARCH_FILLER]
    return [SEARCH_SYNONYMS.get(word, word) for word in words]


# Extra arguments small models add out of habit. They change nothing, so they are dropped, not refused.
HARMLESS_EXTRAS = {"limit", "count", "max_results", "top_k", "n", "page", "sort", "order"}

# What small models call an argument when they guess instead of reading the schema.
ARGUMENT_ALIASES = {
    "source": ("model_id", "repo", "repo_id", "repository", "model", "url", "link", "id", "name"),
    "project_id": ("id", "project", "project_name"),
    "model_id": ("id", "model", "model_name"),
    "path": ("folder", "directory", "file", "file_path", "folder_path"),
    "query": ("q", "search", "keywords", "text"),
    "url": ("link", "source", "address"),
    "name": ("title", "project_name"),
}


def renamed_arguments(schema, arguments):
    """Rename an unknown argument to the one required argument it obviously stands for."""
    if not isinstance(arguments, dict):
        return arguments
    fields = schema.model_fields
    missing = [name for name, field in fields.items() if field.is_required() and name not in arguments]
    unknown = [key for key in arguments if key not in fields]
    result = {key: value for key, value in arguments.items() if key in fields or key not in HARMLESS_EXTRAS}
    unknown = [key for key in unknown if key in result]
    for name in missing:
        match = next((key for key in ARGUMENT_ALIASES.get(name, ()) if key in unknown), None)
        if match:
            result[name] = result.pop(match)
            unknown.remove(match)
    return result


class AppTools:
    def __init__(
        self,
        store,
        jobs,
        library,
        text_models,
        engine,
        training,
        automations,
        settings,
        *,
        projects,
        generation,
        chats,
        model_imports,
    ):
        self.store, self.jobs, self.library, self.text_models = store, jobs, library, text_models
        self.engine, self.training, self.automations, self.settings = engine, training, automations, settings
        self.projects, self.generation, self.chats = projects, generation, chats
        self.model_imports = model_imports
        self.deletion = projects.deletion
        self.lock = threading.RLock()
        self.tools = {}
        self.sandboxes = None
        self.agents = None
        self.providers = None
        register_tools(self)

    def add(self, name, description, schema, handler, *, mutates=False, network=False):
        self.tools[name] = Tool(name, description, schema, handler, mutates, network)

    def definitions(self):
        return [tool.definition() for tool in self.tools.values()]

    def authorize(self, name, actor):
        if self.jobs.maintenance:
            raise UserError("Storage maintenance is running. Try again when it finishes.")
        if actor.get("source") not in {"assistant", "mcp", "agent"}:
            raise UserError("An authorized assistant or MCP client is required.")
        if actor["source"] == "assistant":
            if not self.store.get("chat", actor["chat_id"]).get("assistant_enabled", False):
                raise UserError("Assistant mode is off. No application tools can run.")
        if actor["source"] == "agent":
            agent = self.store.get("agent", actor["agent_id"])
            run = self.store.get("agent_run", actor["agent_run_id"])
            if (
                not agent.get("enabled")
                or run.get("status") != "running"
                or run.get("agent_id") != agent["id"]
                or name not in set(agent.get("tools", [])) & set(run.get("tools", []))
            ):
                raise UserError("This action is not enabled for the current agent run.")
        if (
            actor["source"] == "mcp"
            and name.startswith("workspace_")
            and name not in {"workspace_info", "workspace_insights"}
        ):
            raise UserError(
                "Workspace tools require a bound in-app chat or agent; incoming MCP has no workspace grant."
            )

    def invoke(self, name, arguments, actor):
        self.authorize(name, actor)
        tool = self.tools.get(name)
        if not tool:
            raise UserError(f"Unknown application tool: {name}.")
        arguments = self.named_references(renamed_arguments(tool.schema, arguments))
        try:
            request = tool.schema.model_validate(arguments)
        except ValidationError as exc:
            # Do not echo arbitrary inputs or secrets in validation error messages.
            problems = [f"{'.'.join(map(str, e['loc']))}: {e['msg']}" for e in exc.errors()]
            fields = [
                name + (" (required)" if field.is_required() else "")
                for name, field in tool.schema.model_fields.items()
                if name != "request_id"
            ]
            raise UserError(
                "Invalid tool arguments. "
                + "; ".join(problems[:8])
                + ". This tool takes exactly these arguments: "
                + (", ".join(fields) or "none")
                + "."
            ) from exc
        params = request.model_dump(exclude_none=True)
        retry = params.pop("request_id", None)
        identity = (
            actor["source"]
            + ":"
            + (actor.get("agent_run_id") or actor.get("chat_id") or actor.get("principal_id", "local-mcp"))
        )
        signature = hashlib.sha256(json.dumps([name, params], sort_keys=True).encode()).hexdigest()
        cache_id = hashlib.sha256((identity + ":" + retry).encode()).hexdigest() if retry else None
        with self.lock:
            self.authorize(name, actor)
            if cache_id and tool.mutates:
                cached = next((r for r in self.store.list("tool_request") if r["id"] == cache_id), None)
                if cached and cached.get("status") == "failed":
                    # It failed with a known reason and changed nothing: trying again is safe.
                    cached = None
                if cached:
                    if cached["signature"] != signature:
                        raise UserError("This request_id was already used with different arguments.")
                    if "result" not in cached:
                        raise OutcomeUnknown(
                            "This earlier action has no confirmed outcome. Inspect its task before requesting a new run."
                        )
                    return cached["result"]
            event = {
                "id": uid(),
                "tool": name,
                "arguments": params,
                "actor": actor,
                "created_at": now(),
                "status": "running",
            }
            self.store.put("tool_event", event)
            if cache_id and tool.mutates:
                self.store.put(
                    "tool_request",
                    {
                        "id": cache_id,
                        "signature": signature,
                        "status": "dispatched",
                        "event_id": event["id"],
                        "actor": actor,
                    },
                )
            try:
                result = tool.handler(request, actor)
                event.update(status="completed", result=result, finished_at=now())
                if cache_id and tool.mutates:
                    self.store.put(
                        "tool_request",
                        {
                            "id": cache_id,
                            "signature": signature,
                            "status": "completed",
                            "result": result,
                            "event_id": event["id"],
                            "actor": actor,
                        },
                    )
                return result
            except UserError as exc:
                event.update(status="failed", error=str(exc), finished_at=now())
                if cache_id and tool.mutates:
                    self.store.put(
                        "tool_request",
                        {
                            "id": cache_id,
                            "signature": signature,
                            "status": "failed",
                            "event_id": event["id"],
                            "actor": actor,
                        },
                    )
                raise
            except Exception as exc:
                logger.exception("Application tool %s failed", name)
                event.update(status="failed", error="Tool failed. See data/servus.log.", finished_at=now())
                raise UserError(
                    "This tool could not finish. Check data/servus.log and the relevant app page."
                ) from exc
            finally:
                self.store.put("tool_event", event)

    REFERENCES = {"project_id": ("project",), "model_id": ("model", "text_model"), "lora_id": ("model",)}

    def named_references(self, arguments):
        """Models often give a project or model by its name. Use the record that name means."""
        if not isinstance(arguments, dict):
            return arguments

        def plain(text):
            text = str(text or "").casefold().removeprefix("https://huggingface.co/")
            return "".join(ch for ch in text if ch.isalnum() or ch == "/")

        def resolved(values):
            values = dict(values)
            for key, kinds in self.REFERENCES.items():
                value = values.get(key)
                if not isinstance(value, str) or not value.strip():
                    continue
                rows = [row for kind in kinds for row in self.store.list(kind)]
                if key == "lora_id":
                    rows = [row for row in rows if row.get("kind") == "lora"]
                if any(row["id"] == value for row in rows):
                    continue
                wanted = plain(value)
                matches = [
                    row
                    for row in rows
                    if not row.get("archived")
                    and wanted
                    in {plain(row.get("name")), plain(row.get("repo")), plain(row.get("repo")).split("/")[-1]}
                ]
                if matches:
                    values[key] = max(matches, key=lambda row: row.get("created_at") or "")["id"]
            return values

        result = resolved(arguments)
        if isinstance(result.get("settings"), dict):
            result["settings"] = resolved(result["settings"])
        return result

    def workspace_insights(self):
        # Chart series and per-file rows add context without helping a short hardware explanation.
        hardware = self.insights.hardware.profile()
        usage = self.insights.usage()
        storage = self.insights.status().get("snapshot") or {}
        return {
            "hardware": {
                **{
                    key: hardware[key]
                    for key in [
                        "score",
                        "method",
                        "cpu_name",
                        "cores",
                        "ram_total",
                        "ram_available",
                        "gpu",
                        "disk_free",
                        "starter",
                        "warnings_enabled",
                    ]
                },
                "disk_free_display": size_display(hardware["disk_free"]),
            },
            "usage": {
                key: value for key, value in usage.items() if key not in {"daily", "models", "dimensions"}
            },
            "storage": {
                key: storage[key]
                for key in ["scanned_at", "include_app", "size_bytes", "disk_bytes", "file_count", "scope"]
                if key in storage
            },
            "details": "Open Insights for per-item paths, image dimensions, model activity and live charts. The optional uncapped PC score comes from measured compute workloads; model performance and memory fit remain separate.",
        }

    def workspace(self):
        from servus.infrastructure.desktop.hardware import device_info
        from servus.modules.training.service import capabilities

        device, vram = device_info()
        return {
            "device": device,
            "vram_gb": vram,
            "training": capabilities(),
            "image_families": ["sd", "sdxl", "flux"],
            "text_format": "Transformers safetensors or GGUF with an embedded chat template (llama.cpp). Inspect GGUF variants and select a filename before importing.",
            "generation_presets": ["quick", "balanced", "best"],
            "limits": {"images_per_prompt": 4, "prompts_per_flow": 20},
            "active_jobs": [j for j in self.store.list("job") if j["status"] in {"queued", "running"}],
            "deletion": "Requires human confirmation in the app. No tool can confirm deletion.",
            "chat_privacy": "Other chat transcripts are unavailable unless explicitly shared as context.",
        }

    def actor_model(self, actor):
        if actor["source"] == "agent":
            return self.store.get("agent_run", actor["agent_run_id"])["model_id"]
        if actor["source"] != "assistant":
            raise UserError("External MCP tools are only available in their assigned in-app conversation.")
        return self.store.get("chat", actor["chat_id"])["model_id"]

    def models(self, kind):
        result = []
        for category in (
            ["model", "text_model"] if kind == "all" else ["model" if kind == "image" else "text_model"]
        ):
            result.extend(
                {**m, "model_type": "image" if category == "model" else "text"}
                for m in self.store.list(category)
            )
        if getattr(self, "extensions", None):
            for model in result:
                instructions, skills = self.extensions.instructions(model["id"])
                if skills:
                    model["assigned_skills"] = skills
                    model["planning_instructions"] = instructions
        if kind in {"all", "text"} and self.providers:
            result.extend(
                {**m, "model_type": "text", "execution": "provider"} for m in self.providers.models()
            )
        return result

    def search(self, r, a):
        """Hugging Face matches a query against repository names, so a sentence finds nothing useful.

        Search by the meaningful words instead and merge the results, most downloaded first.
        Chat models are limited to GGUF repositories, the format import_model can download.
        """
        if r.type == "auto":
            r.type = "image" if set(re.findall(r"[a-z0-9]+", r.query.lower())) & IMAGE_WORDS else "text"
        words = search_words(r.query) or [r.query]
        queries = list(dict.fromkeys([" ".join(words), *words]))[:3]
        largest = None
        if r.type == "text":
            # About 0.62 GB per billion parameters at the usual Q4 quality.
            largest = self.model_room() / 1.2 / 0.62 / 1024**3 or None
            asked = set(re.findall(r"[a-z]+", r.query.lower()))
            if asked & {"tiny", "smallest", "lightweight", "mini"}:
                largest = min(largest or 2, 2)
            elif asked & {"small", "smaller", "little", "light", "fast"}:
                largest = min(largest or 4, 4)
            sizes = [size for size in (14, 8, 7, 4, 3, 1.5, 1) if not largest or size <= largest][:3]
            queries = [f"{queries[0]} {size:g}b" for size in sizes] + queries
        found = {}
        try:
            for query in queries:
                if r.type == "image":
                    rows = self.library.search(query)
                else:
                    rows = [
                        {"id": m.id, "downloads": m.downloads or 0, "format": "GGUF"}
                        for m in HfApi().list_models(search=query, filter="gguf", sort="downloads", limit=6)
                    ]
                for row in rows:
                    found.setdefault(row["id"], row)
        except UserError:
            raise
        except Exception as exc:
            raise UserError(
                "Could not reach Hugging Face. Check the internet connection and try again."
            ) from exc
        results = list(found.values())
        if r.type == "text":
            for row in results:
                named = [
                    float(n) for n in re.findall(r"(?<![\d.])(\d+(?:\.\d+)?)b(?![a-z])", row["id"].lower())
                ]
                if named:
                    row["size"] = f"{max(named):g}B"
                    row["fits_this_computer"] = not largest or max(named) <= largest
            fitting = [row for row in results if row.get("fits_this_computer")]
            results = fitting or [row for row in results if "size" not in row] or results
        results = sorted(results, key=lambda row: -row["downloads"])[:8]
        if not results:
            return {"results": [], "hint": "Nothing found. Search again with one or two different keywords."}
        return {
            "results": results,
            "next": 'To download one, call import_model with its id as "source" and type "'
            + r.type
            + '". A suitable file is chosen automatically.',
        }

    def model_room(self):
        """Bytes a chat model file may take on this computer, working space included."""
        hardware = self.insights.hardware.profile()
        return max(
            (hardware.get("gpu") or {}).get("total_bytes") or 0, (hardware.get("ram_total") or 0) * 0.6
        )

    def gguf_choice(self, source):
        """The file to download when a GGUF repository offers many: a balanced size that fits memory."""
        details = self.text_models.inspect(source, require_compatible=False)
        if not details.get("selection_required"):
            return None
        room = self.model_room()
        usable = [v for v in details["variants"] if v["compatible"]]
        fitting = [v for v in usable if not room or v["size_bytes"] * 1.2 < room]
        if usable and not fitting:
            smallest = min(v["size_bytes"] for v in usable) / 1024**3
            raise UserError(
                f"{details['id']} is too large for this computer: its smallest file is {smallest:.1f} GB "
                f"and about {room / 1.2 / 1024**3:.1f} GB fits. Search again for a smaller model, "
                'for example with "1.5b", "3b" or "4b" in the keywords.'
            )
        for wanted in ("q4_k_m", "q4_k_s", "q5_k_m", "q4_0", "q3_k_m", "q6_k", "q8_0"):
            match = next((v for v in fitting if wanted in v["filename"].lower()), None)
            if match:
                return match["filename"]
        return min(fitting, key=lambda v: v["size_bytes"])["filename"] if fitting else None

    def model_type(self, r):
        """Picture or chat model? A repository with GGUF files is a chat model."""
        if r.type != "auto":
            return r.type
        if "gguf" in r.source.lower() or (r.filename or "").lower().endswith(".gguf"):
            return "text"
        try:
            repo = parse_source(r.source)[0]
            names = [item.rfilename.lower() for item in HfApi().model_info(repo).siblings]
        except Exception:
            return "image"
        return (
            "text"
            if any(name.endswith(".gguf") for name in names) or "tokenizer_config.json" in names
            else "image"
        )

    def inspect(self, r, a):
        r.type = self.model_type(r)
        if r.type == "text":
            result = self.text_models.inspect(r.source, require_compatible=False, filename=r.filename)
            return {
                **result,
                "size_display": {
                    key: size_display(result[key])
                    for key in ("size_bytes", "repository_size_bytes", "weight_size_bytes")
                    if key in result
                },
            }
        return self.library.inspect(r.source)

    def import_hub(self, r, a):
        r.type = self.model_type(r)
        if r.type == "text" and not r.filename:
            r.filename = self.gguf_choice(r.source)
        request = (
            HubModel(source=r.source, filename=r.filename)
            if r.type == "text"
            else HubImport(**r.model_dump(exclude={"request_id", "type"}))
        )
        return self.model_imports.start(request, kind=r.type, title="Importing " + r.type + " model")

    def import_local(self, r, a):
        request = (
            LocalModel(path=r.path)
            if r.type == "text"
            else LocalImport(**r.model_dump(exclude={"request_id", "type"}))
        )
        return self.model_imports.start(request, kind=r.type, local=True, title="Adding " + r.type + " model")

    def organize(self, r, a):
        return organize_model(self.store, r.model_id, r.labels, r.collections)

    def create_project(self, request, actor):
        return self.projects.create(
            ProjectCreate(name=request.name, template_id=request.template_id, brief=request.brief)
        )

    def update_project(self, request, actor):
        return self.projects.update(
            request.project_id, ProjectUpdate(name=request.name, archived=request.archived)
        )

    def configure(self, request, actor):
        return self.generation.configure(request.project_id, request.settings)

    def generate(self, request, actor):
        return self.generation.start(request.project_id, request.settings)

    def image_workflow(self, r, a):
        config = r.model_dump(exclude={"request_id", "name", "prompts", "favorite"})
        nodes = [
            {
                "id": "prompts",
                "kind": "prompts",
                "position": {"x": 50, "y": 150},
                "config": {"prompts": r.prompts},
            },
            {"id": "images", "kind": "generate", "position": {"x": 360, "y": 150}, "config": config},
        ]
        edges = [{"id": "prompts-images", "source": "prompts", "target": "images"}]
        if r.favorite:
            nodes.append(
                {
                    "id": "favorites",
                    "kind": "favorites",
                    "position": {"x": 670, "y": 150},
                    "config": {"favorite": True},
                }
            )
            edges.append({"id": "images-favorites", "source": "images", "target": "favorites"})
        workflow = Workflow(name=r.name, nodes=nodes, edges=edges, dedicated_environment=True)
        preview = self.automations.preview(workflow)
        saved = self.automations.save(workflow)
        return {
            "workflow": saved,
            "preview": preview,
            "message": "Saved. Open Automation to inspect or run this flow.",
        }

    def dataset(self, r, a):
        with self.jobs.lock, self.store.lock:
            return self.training.datasets.create(DatasetCreate(**r.model_dump(exclude={"request_id"})))

    def captions(self, r, a):
        request = CaptionUpdate(captions=r.captions)
        with self.jobs.lock, self.store.lock:
            return self.training.datasets.captions(r.dataset_id, request.captions)

    def configure_chat(self, request, actor):
        if actor["source"] != "assistant":
            raise UserError("This tool is only available inside its own conversation.")
        changes = request.model_dump(exclude_none=True, exclude={"request_id"})
        if "context_limit" in request.model_fields_set:
            changes["context_limit"] = request.context_limit
        self.chats.configure_next_reply(actor["chat_id"], changes)
        return {"updated": changes, "applies": "next reply"}

    def request_deletion(self, r, a):
        preview = self.deletion.preview(r.project_id)
        approval = {
            "id": uid(),
            "project_id": r.project_id,
            "preview": preview,
            "actor": a,
            "status": "pending",
            "created_at": now(),
            "expires_at": (datetime.now(UTC) + timedelta(hours=1)).isoformat(),
        }
        self.store.put("approval", approval)
        return {
            "confirmation_required": True,
            "approval_id": approval["id"],
            "project": preview,
            "message": "Waiting for human confirmation in Servus. No files were deleted.",
        }

    def confirm_deletion(self, approval_id, confirmation):
        with self.lock:
            approval = self.store.get("approval", approval_id)
            if approval["status"] != "pending":
                raise UserError("This confirmation is no longer pending.")
            if datetime.fromisoformat(approval["expires_at"]) < datetime.now(UTC):
                raise UserError("This confirmation expired. Request a new preview.")
            project = self.store.get("project", approval["project_id"])
            if (project["name"], project["folder"]) != (
                approval["preview"]["name"],
                approval["preview"]["folder"],
            ):
                raise UserError("The project changed. Request a new deletion preview.")
            result = self.deletion.delete(project["id"], confirmation)
            approval.update(status="completed", finished_at=now(), result=result)
            self.store.put("approval", approval)
            return approval

    def reject_deletion(self, approval_id):
        with self.lock:
            approval = self.store.get("approval", approval_id)
            if approval["status"] != "pending":
                raise UserError("This confirmation is no longer pending.")
            approval.update(status="rejected", finished_at=now())
            return self.store.put("approval", approval)
