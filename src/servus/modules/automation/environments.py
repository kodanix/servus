"""Workflow ownership binds host services to one project and private code workspace.

Containers still execute through Sandboxes; this service never runs host code.
Binding IDs are installation metadata, not portable environment definitions.
"""

from servus.core.config import UserError
from servus.modules.projects.schemas import ProjectCreate
from servus.modules.sandboxes.schemas import CreateWorkspace

PROJECT_NODES = {"generate", "save_text", "agent", "workspace"}


class WorkflowEnvironments:
    def __init__(self, store, projects, sandboxes):
        self.store, self.projects, self.sandboxes = store, projects, sandboxes
        self.lock = sandboxes.lock

    def bind(self, record, previous):
        binding = previous.get("environment_binding")
        if binding and not record["dedicated_environment"]:
            raise UserError(
                "This automation owns a private workspace. Duplicate it to change its isolation policy."
            )
        if not record["dedicated_environment"]:
            return record
        project_ids = {
            n["config"].get("project_id") for n in record["nodes"] if n["kind"] in PROJECT_NODES
        } - {None, ""}
        if len(project_ids) > 1:
            raise UserError("A private automation must use one project for all its outputs.")
        if binding:
            workspace = self.sandboxes.get(binding["workspace_id"])
            if (
                workspace.get("workflow_id") != record["id"]
                or workspace["project_id"] != binding["project_id"]
            ):
                raise UserError(
                    "The automation workspace ownership does not match. Restore its project or create a new automation."
                )
            if project_ids and project_ids != {binding["project_id"]}:
                raise UserError(
                    "This automation is bound to its project. Duplicate it to choose another project."
                )
        else:
            project = (
                self.sandboxes.project(next(iter(project_ids)))
                if project_ids
                else self.projects.create(ProjectCreate(name=record["name"]))
            )
            workspace = self.sandboxes.create(
                CreateWorkspace(project_id=project["id"], name=record["name"], assistant_enabled=True)
            )
            workspace["workflow_id"] = record["id"]
            self.sandboxes.persist(workspace)
            binding = {"project_id": project["id"], "workspace_id": workspace["id"]}
        self.sandboxes.project(binding["project_id"])
        for node in record["nodes"]:
            config = node["config"]
            if node["kind"] in PROJECT_NODES:
                config["project_id"] = binding["project_id"]
            if node["kind"] in {"agent", "workspace"}:
                if previous.get("environment_binding") and config.get("workspace_id") not in {
                    None,
                    "",
                    binding["workspace_id"],
                }:
                    raise UserError("Code and agent steps must use this automation's private workspace.")
                config["workspace_id"] = binding["workspace_id"]
        record["environment_binding"] = binding
        return record

    def describe(self, record):
        binding = record.get("environment_binding")
        if not binding:
            return {
                "mode": "legacy",
                "message": "Save with a dedicated environment to isolate this automation.",
            }
        workspace = self.sandboxes.get(binding["workspace_id"])
        project = self.sandboxes.project(binding["project_id"])
        return {
            "mode": "dedicated",
            **binding,
            "project_name": project["name"],
            "folder": workspace["folder"],
            "status": workspace["status"],
            "assistant_enabled": workspace["assistant_enabled"],
            "capabilities": {
                "python_node_cpu": True,
                "network_in_container": False,
                "host_mounts": False,
                "email_connector": False,
                "desktop_widget_host": False,
                "gpu_video_runtime": False,
            },
            "message": "Private files and bounded CPU containers. Web and model downloads use separate application tools. Email, desktop widgets and GPU video require additional adapters.",
        }
