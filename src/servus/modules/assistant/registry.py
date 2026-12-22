"""Declarative tool catalogue grouped by application capability."""

from collections.abc import Callable
from dataclasses import dataclass

from pydantic import BaseModel

from servus.core.config import UserError
from servus.modules.assistant import schemas as s
from servus.modules.automation.catalog import automation_blocks
from servus.modules.images.repository import ImageRepository


@dataclass
class Tool:
    name: str
    description: str
    schema: type[BaseModel]
    handler: Callable
    mutates: bool = False
    network: bool = False

    def definition(self):
        return {
            "name": self.name,
            "description": self.description,
            "input_schema": self.schema.model_json_schema(),
            "mutates": self.mutates,
            "network": self.network,
        }


def register_tools(tools):
    register_workspace(tools)
    register_extensions(tools)
    register_models(tools)
    register_projects(tools)
    register_automation(tools)
    register_jobs(tools)
    register_training(tools)
    register_chat(tools)


def register_workspace(tools):
    tools.add(
        "workspace_insights",
        "Read recorded usage, measured storage totals (if scanned), hardware capacity estimates and recommended starting parameters.",
        s.Empty,
        lambda r, a: tools.workspace_insights(),
    )
    tools.add(
        "workspace_info",
        "Read device, model compatibility, app limits and active jobs.",
        s.Empty,
        lambda r, a: tools.workspace(),
    )


def register_extensions(tools):
    tools.add(
        "list_extension_tools",
        "List external MCP tools explicitly allowed for this chat model, including their exact input schemas. In-app assistant only.",
        s.Empty,
        lambda r, a: tools.extensions.available(tools.actor_model(a), a),
    )
    tools.add(
        "call_extension_tool",
        "Call an external MCP tool listed by list_extension_tools. Only allowed servers/tools are usable. Deletion requires human confirmation; never retry a timed-out mutation blindly.",
        s.ExtensionCall,
        lambda r, a: tools.extensions.call(tools.actor_model(a), r, a),
        mutates=True,
        network=True,
    )


def register_models(tools):
    tools.add(
        "list_models",
        "List installed image or text models and their IDs. Always use real IDs.",
        s.ModelList,
        lambda r, a: tools.models(r.type),
    )
    tools.add(
        "search_models",
        "Search Hugging Face for models to download, by a few keywords. Follow with import_model.",
        s.ModelSearch,
        tools.search,
        network=True,
    )
    tools.add(
        "inspect_model",
        "Fetch Hugging Face metadata, license and file sizes. GGUF models list quantization variants; inspect with filename to select one before import_model. Text models report can_import and incompatibility reasons. Does not download weights.",
        s.ModelInspect,
        tools.inspect,
        network=True,
    )
    tools.add(
        "import_model",
        "Download a model from Hugging Face into Servus and wait until it is ready. Only \"source\" is needed; the right file is chosen automatically.",
        s.ModelImport,
        tools.import_hub,
        mutates=True,
        network=True,
    )
    tools.add(
        "import_local_model",
        "Register a model from a user-provided local file/folder. No file guessing.",
        s.LocalImport,
        tools.import_local,
        mutates=True,
    )
    tools.add(
        "organize_model",
        "Set image model custom labels and collections. Does not alter weights.",
        s.Organize,
        tools.organize,
        mutates=True,
    )


def register_projects(tools):
    tools.add(
        "refresh_model_labels",
        "Refresh an image model's detected/publisher labels from its local files.",
        s.ModelID,
        lambda r, a: tools.library.refresh_labels(r.model_id),
        mutates=True,
    )
    tools.add(
        "list_projects",
        "List projects, their IDs, saved generation settings and archive state.",
        s.ProjectList,
        lambda r, a: [p for p in tools.store.list("project") if r.include_archived or not p.get("archived")],
    )
    tools.add(
        "create_project",
        "Create a project from text-to-image (default), speech-to-text, text-to-speech or custom. "
        "Audio templates prepare folders only; they do not install or run audio models. "
        "No model or generation setup is required. Stop here if the user only asked to create a project.",
        s.ProjectCreate,
        tools.create_project,
        mutates=True,
    )
    tools.add(
        "update_project",
        "Rename, archive or restore a project. Archive retains all files.",
        s.ProjectUpdate,
        tools.update_project,
        mutates=True,
    )
    tools.add(
        "configure_project",
        "Save an explicitly requested IMAGE generation setup with an installed IMAGE model, prompt, quality, shape, seed, LoRA and count. Text models cannot be used here. Does not generate.",
        s.ConfigureProject,
        tools.configure,
        mutates=True,
    )
    tools.add(
        "generate_images",
        "Generate images in an existing project using an installed model. Returns a job.",
        s.Generate,
        tools.generate,
        mutates=True,
    )
    tools.add(
        "list_outputs",
        "List saved images and their prompts, seeds and favorites in one project.",
        s.ProjectID,
        lambda r, a: ImageRepository(tools.store).list(r.project_id)[:80],
    )
    tools.add(
        "favorite_output",
        "Set or clear a saved image's favorite status.",
        s.OutputID,
        lambda r, a: ImageRepository(tools.store).favorite(r.output_id, r.favorite),
        mutates=True,
    )
    tools.add(
        "request_project_deletion",
        "Prepare permanent deletion for a HUMAN confirmation in Servus. This tool never deletes anything.",
        s.ProjectID,
        tools.request_deletion,
        mutates=True,
    )


def register_automation(tools):
    tools.add(
        "automation_blocks",
        "Discover workflow building blocks, typed connections and example recipes. Pass kind for its exact configuration schema. Read-only; does not create or run anything.",
        s.AutomationBlocks,
        lambda r, a: automation_blocks(r.kind),
    )

    def save_workflow(request, actor):
        workflow = request.workflow
        if not request.workflow_id and "dedicated_environment" not in workflow.model_fields_set:
            workflow = workflow.model_copy(update={"dedicated_environment": True})
        return tools.automations.save(workflow, request.workflow_id)

    def open_workspace(request, actor):
        if actor.get("source") != "assistant":
            raise UserError("Only an in-app chat can bind its workspace. Configure agents separately.")
        record = tools.store.get("workflow", request.workflow_id)
        info = tools.automations.environments.describe(record)
        if info["mode"] != "dedicated":
            raise UserError("Save this workflow with dedicated_environment=true first.")
        tools.chats.configure_next_reply(
            actor["chat_id"], {"workspace_id": info["workspace_id"], "web_project_id": info["project_id"]}
        )
        return info

    tools.add(
        "workflow_environment",
        "Inspect a saved workflow's private workspace and available capabilities. Email, desktop widgets and GPU video adapters may be unavailable.",
        s.WorkflowID,
        lambda r, a: tools.automations.environments.describe(tools.store.get("workflow", r.workflow_id)),
    )
    tools.add(
        "open_workflow_workspace",
        "Bind this chat to a workflow's private workspace so workspace file, prepare and run tools can build its code. Requires Assistant mode and existing workspace access.",
        s.WorkflowID,
        open_workspace,
        mutates=True,
    )
    tools.add(
        "list_workflows",
        "List saved visual automation workflows, including archived definitions.",
        s.Empty,
        lambda r, a: tools.store.list("workflow"),
    )
    tools.add(
        "create_image_workflow",
        "Create and validate a visual prompts-to-images flow, optionally marking outputs as favorites. quality=best uses the app's highest preset. Does NOT run the flow.",
        s.ImageWorkflow,
        tools.image_workflow,
        mutates=True,
    )
    tools.add(
        "save_workflow",
        "Create or replace a typed visual workflow. New workflows default to dedicated_environment=true, assigning their own project/workspace. Nodes: models, filter, labels, groups, tag, collection, prompts, generate, favorites, template, text, save_text, agent, workspace. Does not execute code.",
        s.SaveWorkflow,
        save_workflow,
        mutates=True,
    )
    tools.add(
        "preview_workflow",
        "Validate and estimate a saved workflow before execution without generating.",
        s.WorkflowID,
        lambda r, a: tools.automations.preview(
            tools.automations.definition(tools.store.get("workflow", r.workflow_id))
        ),
    )
    tools.add(
        "run_workflow",
        "Execute a saved visual workflow. Returns its run and job IDs.",
        s.WorkflowID,
        lambda r, a: tools.automations.start(r.workflow_id),
        mutates=True,
    )
    tools.add(
        "archive_workflow",
        "Archive a saved visual workflow definition.",
        s.WorkflowID,
        lambda r, a: tools.automations.archive(r.workflow_id),
        mutates=True,
    )


def register_jobs(tools):
    tools.add(
        "list_jobs",
        "Read the 40 most recent jobs and their completion/failure status.",
        s.Empty,
        lambda r, a: tools.store.list("job")[:40],
    )
    tools.add(
        "get_job",
        "Get a specific job's progress and actual result; queued is not completed.",
        s.JobID,
        lambda r, a: tools.store.get("job", r.job_id),
    )
    tools.add(
        "cancel_job",
        "Request cancellation of an active import, generation, training or workflow job.",
        s.JobID,
        lambda r, a: tools.jobs.cancel(r.job_id),
        mutates=True,
    )


def register_training(tools):
    tools.add(
        "list_datasets",
        "List a project's copied training datasets, image IDs and captions.",
        s.ProjectID,
        lambda r, a: [d for d in tools.store.list("dataset") if d["project_id"] == r.project_id],
    )
    tools.add(
        "import_dataset",
        "Copy image files from a user-provided local folder into a project dataset.",
        s.DatasetImport,
        tools.dataset,
        mutates=True,
    )
    tools.add(
        "update_captions", "Update dataset captions by image ID.", s.Captions, tools.captions, mutates=True
    )
    tools.add(
        "start_training",
        "Start a supported SD/SDXL LoRA training run with explicit settings and a captioned dataset. Returns a job.",
        s.Train,
        lambda r, a: tools.training.start(r.settings),
        mutates=True,
    )
    tools.add(
        "list_training_runs",
        "Read saved training runs and settings for a project.",
        s.ProjectID,
        lambda r, a: tools.training.list(r.project_id),
    )
    tools.add(
        "get_training_run",
        "Read training run status, loss and saved weights metadata.",
        s.RunID,
        lambda r, a: tools.training.get(r.run_id),
    )


def register_chat(tools):
    tools.add(
        "configure_this_chat",
        "Change this chat's model, reply settings, automatic/manual context, optional context_limit ceiling, memory reserve or auto_compact switch for future replies. A context_window without context_mode means manual. Null context_limit clears its ceiling. Does not read other chats.",
        s.ChatConfig,
        tools.configure_chat,
        mutates=True,
    )
