"""Node handlers; graph ordering and run status stay in the coordinator."""

from dataclasses import dataclass
from typing import TYPE_CHECKING

from servus.core.config import UserError
from servus.core.ports import TaskContext
from servus.modules.automation.actions import matches, transform
from servus.modules.automation.graph import union
from servus.modules.automation.progress import GenerationContext
from servus.modules.images.repository import ImageRepository
from servus.modules.images.schemas import GenerateRequest

if TYPE_CHECKING:
    from servus.modules.automation.service import Automations


@dataclass
class NodeState:
    service: "Automations"
    run: dict
    context: TaskContext
    node_index: int
    node_count: int
    image_ids: list[str]
    model_ids: list[str]


def source_models(node, settings, values, state: NodeState):
    values = state.run["source_model_ids"]
    return values


def source_prompts(node, settings, values, state: NodeState):
    values = settings["prompts"]
    return values


def filter_models(node, settings, values, state: NodeState):
    values = [value for value in values if matches(state.service.store.get("model", value), settings)]
    return values


def organize_models(node, settings, values, state: NodeState):
    for model_id in values:
        state.context.check()
        with state.service.store.lock:
            model = state.service.store.get("model", model_id)
            state.service.store.put("model", transform(model, node.kind, settings))
        if model_id not in state.model_ids:
            state.model_ids.append(model_id)
        state.service.update(state.run["id"], model_ids=state.model_ids)
    return values


def generate_images(node, settings, values, state: NodeState):
    state.service.generation_config(settings)
    generated = []
    for prompt_index, prompt in enumerate(values):
        state.context.check()
        options = {key: value for key, value in settings.items() if key != "project_id"}
        if options["seed"] is not None:
            options["seed"] = (options["seed"] + prompt_index * options["count"]) % 2**32
        request = GenerateRequest(prompt=prompt, **options)
        proxy = GenerationContext(
            state.service,
            state.run["id"],
            state.context,
            state.node_index,
            state.node_count,
            prompt_index,
            len(values),
            state.image_ids,
            {
                "automation_id": state.run["workflow_id"],
                "automation_run_id": state.run["id"],
                "workflow_node_id": node.id,
            },
        )
        result = state.service.engine.generate(settings["project_id"], request, proxy)
        generated.extend(result["output_ids"])
        state.image_ids[:] = union([state.image_ids, result["output_ids"]])
    values = generated
    return values


def favorite_images(node, settings, values, state: NodeState):
    for output_id in values:
        state.context.check()
        ImageRepository(state.service.store).favorite(output_id, settings["favorite"])
    return values


def render_template(node, settings, values, state: NodeState):
    values = [settings["template"].replace("{input}", value) for value in values]
    if any(len(v) > 8000 for v in values):
        raise UserError("A rendered prompt exceeds 8,000 characters. Shorten the template or input.")
    return values


def generate_text(node, settings, values, state: NodeState):
    model = state.service.text_model(settings)
    generated = []
    for prompt_index, prompt in enumerate(values):
        state.context.check()
        if len(prompt) > 8000:
            raise UserError("Text input exceeds 8,000 characters. Add a shorter template or response limit.")
        proxy = GenerationContext(
            state.service,
            state.run["id"],
            state.context,
            state.node_index,
            state.node_count,
            prompt_index,
            len(values),
            state.image_ids,
            {},
        )
        result = state.service.text_engine.reply(
            model,
            {
                "content": prompt,
                "system_prompt": settings["system_prompt"],
                "turns": [],
                "sources": [],
            },
            {
                k: settings[k]
                for k in (
                    "temperature",
                    "max_tokens",
                    "context_window",
                    "context_mode",
                    "context_preference",
                    "context_target",
                    "context_limit",
                    "memory_reserve_mb",
                    "auto_compact",
                )
            },
            proxy,
            lambda *_: None,
        )
        content = result["content"]
        state.service.save_result(
            state.run["id"],
            node.id,
            prompt_index,
            content,
            prompt=prompt,
            model_id=model["id"],
            usage={
                k: result[k]
                for k in (
                    "input_tokens",
                    "output_tokens",
                    "seconds",
                    "tokens_per_second",
                    "time_to_first_token",
                )
                if k in result
            },
        )
        generated.append(content)
    values = generated
    return values


def save_text(node, settings, values, state: NodeState):
    state.service.text_project(settings)
    for text_index, content in enumerate(values):
        state.context.check()
        state.service.save_result(
            state.run["id"], node.id, text_index, content, filename=settings["filename"]
        )
    return values


def run_agent(node, settings, values, state: NodeState):
    result_values = []
    for index, value in enumerate(values):
        state.context.check()
        result = state.service.run_agent(settings, value, state.context)
        if result.get("awaiting_confirmation"):
            raise UserError(
                "This agent is waiting for confirmation in Extensions. Later workflow steps have not run. Review the pending action before starting a new run."
            )
        content = result.get("content", "")
        state.service.save_result(
            state.run["id"],
            node.id,
            index,
            content,
            agent_id=settings["agent_id"],
            agent_run_id=result.get("agent_run_id"),
        )
        result_values.append(content)
    return result_values


def run_workspace(node, settings, values, state: NodeState):
    result_values = []
    for index, value in enumerate(values):
        state.context.check()
        result = state.service.execute_workspace(settings, value, state.context)
        content = result.get("content", "")
        state.service.save_result(
            state.run["id"],
            node.id,
            index,
            content,
            workspace_id=settings["workspace_id"],
            workspace_run_id=result.get("run_id"),
        )
        with state.service.store.lock:
            run = state.service.store.get("automation_run", state.run["id"])
            artifacts = [
                *run.get("artifacts", []),
                {
                    "node_id": node.id,
                    "workspace_id": settings["workspace_id"],
                    "run_id": result.get("run_id"),
                    "files": result.get("files", []),
                },
            ]
            state.service.update(run["id"], artifacts=artifacts)
        if result.get("exit_code", 0) != 0:
            raise UserError(
                "The workspace command failed. Its log and completed files are kept in the project workspace."
            )
        result_values.append(content)
    return result_values


HANDLERS = {
    "models": source_models,
    "prompts": source_prompts,
    "filter": filter_models,
    "labels": organize_models,
    "groups": organize_models,
    "tag": organize_models,
    "collection": organize_models,
    "generate": generate_images,
    "favorites": favorite_images,
    "template": render_template,
    "text": generate_text,
    "save_text": save_text,
    "agent": run_agent,
    "workspace": run_workspace,
}


def execute_node(node, settings, values, state):
    return HANDLERS[node.kind](node, settings, values, state)
