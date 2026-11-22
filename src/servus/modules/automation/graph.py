from collections import deque

from pydantic import ValidationError

from servus.core.config import UserError
from servus.modules.automation.schemas import CONFIGS, Workflow

INPUTS = {
    "models": None,
    "prompts": None,
    "filter": "models",
    "labels": "models",
    "groups": "models",
    "tag": "models",
    "collection": "models",
    "generate": "prompts",
    "favorites": "images",
    "template": "prompts",
    "text": "prompts",
    "save_text": "prompts",
    "agent": "prompts",
    "workspace": "prompts",
}
OUTPUTS = {
    "models": "models",
    "filter": "models",
    "labels": "models",
    "groups": "models",
    "tag": "models",
    "collection": "models",
    "prompts": "prompts",
    "generate": "images",
    "favorites": "images",
    "template": "prompts",
    "text": "prompts",
    "save_text": "prompts",
    "agent": "prompts",
    "workspace": "prompts",
}
TITLES = {
    "models": "Model library",
    "filter": "Filter models",
    "labels": "Auto-label",
    "groups": "Group models",
    "tag": "Add labels",
    "collection": "Add to collection",
    "prompts": "Prompt list",
    "generate": "Generate images",
    "favorites": "Favorite images",
    "template": "Prompt template",
    "text": "Write with a model",
    "save_text": "Save text to project",
    "agent": "Run an agent",
    "workspace": "Run code in workspace",
}


def compile_graph(workflow: Workflow):
    nodes = {node.id: node for node in workflow.nodes}
    if len(nodes) != len(workflow.nodes):
        raise UserError("Each step needs a unique ID.")
    incoming = {node_id: [] for node_id in nodes}
    outgoing = {node_id: [] for node_id in nodes}
    seen, edge_ids = set(), set()
    for edge in workflow.edges:
        if edge.id in edge_ids or (edge.source, edge.target) in seen:
            raise UserError("Remove duplicate arrows.")
        if edge.source not in nodes or edge.target not in nodes:
            raise UserError("An arrow points to a step that no longer exists.")
        if edge.source == edge.target:
            raise UserError("A step cannot connect to itself.")
        if OUTPUTS[nodes[edge.source].kind] != INPUTS[nodes[edge.target].kind]:
            raise UserError(
                "These steps use different data. Connect model steps to models, prompts to generation, and images to favorites."
            )
        if edge.source_port not in {None, OUTPUTS[nodes[edge.source].kind]} or edge.target_port not in {
            None,
            INPUTS[nodes[edge.target].kind],
        }:
            raise UserError("An arrow uses a port not supported by its step.")
        edge_ids.add(edge.id)
        seen.add((edge.source, edge.target))
        incoming[edge.target].append(edge.source)
        outgoing[edge.source].append(edge.target)
    roots = [node for node in workflow.nodes if INPUTS[node.kind] is None]
    if not roots or (workflow.schema_version == 1 and len(roots) != 1):
        raise UserError("Use exactly one starting step: Model library or Prompt list.")
    if any(not incoming[node.id] for node in workflow.nodes if INPUTS[node.kind] is not None):
        raise UserError("Connect every action to an earlier step. There are disconnected steps.")
    degree = {node_id: len(parents) for node_id, parents in incoming.items()}
    queue = deque(root.id for root in roots)
    ordered = []
    while queue:
        current = queue.popleft()
        ordered.append(nodes[current])
        for child in outgoing[current]:
            degree[child] -= 1
            if degree[child] == 0:
                queue.append(child)
    if len(ordered) != len(nodes):
        raise UserError("Remove loops and connect every step to the starting step.")
    if len(ordered) < 2:
        raise UserError("Add at least one action after the starting step.")
    config = {}
    for node in ordered:
        try:
            config[node.id] = CONFIGS[node.kind].model_validate(node.config).model_dump()
        except ValidationError as exc:
            raise UserError(f"{TITLES[node.kind]}: {exc.errors()[0]['msg']}") from exc
    return ordered, incoming, config


def union(values):
    return list(dict.fromkeys(value for group in values for value in group))
