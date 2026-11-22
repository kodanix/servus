"""Composition callbacks keep cross-feature orchestration out of HTTP routes."""

from servus.core.config import UserError
from servus.core.identity import now
from servus.modules.assistant.agents import AgentDefinition
from servus.modules.automation.environments import WorkflowEnvironments
from servus.modules.extensions.schemas import Skill


def bind_workflows(automations, packages, agents, sandboxes, extensions, projects):
    def validate_workspace(config):
        workspace = sandboxes.get(config.get("workspace_id", ""))
        if not workspace.get("assistant_enabled") or workspace["project_id"] != config.get("project_id"):
            raise UserError("Choose a workspace in this project and allow assistant access first.")
        sandboxes.project(workspace["project_id"])

    def install_definition(kind, definition):
        content = definition.get("content", definition)
        definition = {
            "name": definition.get("name", "Imported definition"),
            **(content if isinstance(content, dict) else {"content": content}),
        }
        if kind == "agent":
            fields = {k: v for k, v in definition.items() if k in AgentDefinition.model_fields}
            fields.update(enabled=False, tools=[], mcp_tools=[], workspace_id=None)
            return agents.save(AgentDefinition(**fields), imported=True)
        if kind == "skill":
            fields = {k: v for k, v in definition.items() if k in Skill.model_fields}
            fields.update(enabled=False, model_ids=[])
            return extensions.save_skill(Skill(**fields), provenance={"source": "Workflow package"})
        raise UserError("This package definition must be configured manually before installation.")

    automations.packages = packages
    automations.environments = WorkflowEnvironments(automations.store, projects, sandboxes)
    automations.validate_prepared = packages.validate_workflow
    automations.run_agent = agents.run
    automations.validate_agent = agents.validate
    automations.execute_workspace = sandboxes.workflow_execute
    automations.validate_workspace = validate_workspace
    packages.definition_installer = install_definition


def recover_agent_runs(store):
    for run in store.list("agent_run"):
        if run.get("status") in {"queued", "running"}:
            run.update(
                status="interrupted",
                finished_at=now(),
                message="Interrupted; completed actions are retained. Review before starting a new run.",
            )
            store.put("agent_run", run)
