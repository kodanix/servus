"""Discoverable workflow building blocks backed by the executor's actual schemas."""

from servus.modules.automation.graph import INPUTS, OUTPUTS, TITLES
from servus.modules.automation.schemas import CONFIGS

GUIDANCE = {
    "models": "Installed image-model/LoRA catalogue; does not download weights.",
    "filter": "Filter the incoming models by metadata.",
    "labels": "Refresh metadata labels while preserving custom labels.",
    "groups": "Organize models into metadata-based collections without moving files.",
    "tag": "Add custom labels to incoming models.",
    "collection": "Add models to a named collection.",
    "prompts": "Start with a list of text inputs; each entry is processed separately.",
    "generate": "Needs an installed image model; saves images to the workflow project.",
    "favorites": "Mark or unmark incoming images as favorites.",
    "template": "Insert each incoming text at the literal {input} placeholder.",
    "text": "Needs an installed text model. One isolated reply per input; no tools or chat history.",
    "save_text": "Save incoming text as Markdown files in the workflow project.",
    "agent": "Needs an enabled saved agent with explicit tools and bounded steps/time. Can use permitted web/MCP tools.",
    "workspace": "Needs a prepared Docker/Podman workspace and existing script. CPU Python/Node only; no network or host mounts.",
}


def recipe(name, steps):
    return {
        "name": name,
        "dedicated_environment": True,
        "nodes": [
            {"id": f"step{index}", "kind": kind, "config": config, "position": {"x": index * 280, "y": 0}}
            for index, (kind, config) in enumerate(steps)
        ],
        "edges": [
            {"id": f"edge{index}", "source": f"step{index}", "target": f"step{index + 1}"}
            for index in range(len(steps) - 1)
        ],
    }


def automation_blocks(kind=None):
    if kind is not None:
        return {
            "kind": kind,
            "title": TITLES[kind],
            "input": INPUTS[kind],
            "output": OUTPUTS[kind],
            "guidance": GUIDANCE[kind],
            "config_schema": CONFIGS[kind].model_json_schema(),
        }
    return {
        "blocks": [
            {
                "kind": key,
                "title": TITLES[key],
                "input": INPUTS[key],
                "output": OUTPUTS[key],
                "guidance": GUIDANCE[key],
            }
            for key in CONFIGS
        ],
        "instructions": "Call automation_blocks with kind to get its exact config schema. Discover actual model/agent IDs; fill empty model_id/agent_id and replace sample input before saving. Dedicated environments assign project/workspace IDs on save. Then preview_workflow; run_workflow only if execution was requested. Check returned job IDs before claiming completion.",
        "examples": [
            recipe("Organize image models", [("models", {}), ("labels", {}), ("groups", {})]),
            recipe(
                "Notes to Markdown",
                [
                    ("prompts", {"prompts": ["Replace with the user's notes"]}),
                    (
                        "template",
                        {"template": "Turn these notes into concise Markdown. Preserve facts:\n{input}"},
                    ),
                    ("text", {"model_id": ""}),
                    ("save_text", {"filename": "notes"}),
                ],
            ),
            recipe(
                "Research and save",
                [
                    ("prompts", {"prompts": ["Replace with a research question"]}),
                    ("agent", {"agent_id": ""}),
                    ("save_text", {"filename": "research"}),
                ],
            ),
        ],
        "unavailable": [
            "scheduled triggers",
            "email connector",
            "desktop widget host",
            "GPU video runtime",
            "workflow-as-a-node",
        ],
    }
