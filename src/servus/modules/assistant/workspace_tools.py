"""Workspace capabilities require a user-selected, explicitly enabled binding."""

from pydantic import Field

from servus.core.config import UserError
from servus.modules.assistant.schemas import Args
from servus.modules.sandboxes.schemas import ConfigureWorkspace, FileWrite, Recipe, RunRequest


class WorkspaceID(Args):
    workspace_id: str = Field(min_length=1, max_length=100)


class ReadFile(WorkspaceID):
    path: str = Field(min_length=1, max_length=240)


class WriteFile(ReadFile):
    content: str = Field(max_length=512 * 1024)
    expected_sha256: str | None = None


class Run(WorkspaceID):
    argv: list[str] = Field(min_length=1, max_length=40)
    timeout_seconds: int | None = Field(default=None, ge=5, le=600)


class Configure(WorkspaceID):
    recipe: Recipe


def bound_workspace(tools, workspace_id, actor):
    source = actor.get("source")
    if source == "assistant":
        chat = tools.store.get("chat", actor["chat_id"])
        selected = chat.get("workspace_id") if chat.get("assistant_enabled") else None
    elif source == "agent":
        run = tools.store.get("agent_run", actor["agent_run_id"])
        selected = run.get("workspace_id") if run.get("status") == "running" else None
    else:
        raise UserError("Workspace execution is available only to a bound in-app chat or agent.")
    if not selected or selected != workspace_id:
        raise UserError("Choose this workspace in Chat or in the agent settings before using its tools.")
    record = tools.sandboxes.get(workspace_id)
    if not record.get("assistant_enabled"):
        raise UserError("Assistant access is off for this workspace.")
    project = tools.store.get("project", record["project_id"])
    if project.get("archived"):
        raise UserError("Restore the workspace's project before using its tools.")
    if source == "agent" and actor.get("project_id") != record["project_id"]:
        raise UserError("This workspace is outside the agent's project.")
    return record


def register_workspace_tools(tools):
    def files(request, actor):
        record = bound_workspace(tools, request.workspace_id, actor)
        return {"workspace_id": record["id"], "files": record.get("files", []), "status": record["status"]}

    def read(request, actor):
        bound_workspace(tools, request.workspace_id, actor)
        return tools.sandboxes.read_file(request.workspace_id, request.path)

    def write(request, actor):
        bound_workspace(tools, request.workspace_id, actor)
        record = tools.sandboxes.write_file(
            request.workspace_id,
            FileWrite(path=request.path, content=request.content, expected_sha256=request.expected_sha256),
        )
        return {"workspace_id": record["id"], "files": record["files"]}

    def run(request, actor):
        bound_workspace(tools, request.workspace_id, actor)
        return tools.sandboxes.execute(
            request.workspace_id,
            RunRequest(argv=request.argv, timeout_seconds=request.timeout_seconds),
            require_assistant=True,
        )

    def stop(request, actor):
        bound_workspace(tools, request.workspace_id, actor)
        return tools.sandboxes.stop(request.workspace_id)

    def configure(request, actor):
        bound_workspace(tools, request.workspace_id, actor)
        return tools.sandboxes.configure(request.workspace_id, ConfigureWorkspace(recipe=request.recipe))

    def prepare(request, actor):
        bound_workspace(tools, request.workspace_id, actor)
        return tools.sandboxes.prepare(request.workspace_id, require_assistant=True)

    for name, description, schema, handler, mutation in (
        (
            "workspace_configure",
            "Choose Python or Node, bounded resources, and optional HTTPS dependencies pinned by SHA256 in the selected workspace. Cannot change assistant access or mount host files.",
            Configure,
            configure,
            True,
        ),
        (
            "workspace_prepare",
            "Prepare the selected workspace's pinned template and dependencies. Returns a job; wait before running code.",
            WorkspaceID,
            prepare,
            True,
        ),
        (
            "workspace_files",
            "List saved files in the user-selected project workspace. Requires assistant access.",
            WorkspaceID,
            files,
            False,
        ),
        (
            "workspace_read_file",
            "Read a UTF-8 text file from the selected isolated workspace.",
            ReadFile,
            read,
            False,
        ),
        (
            "workspace_write_file",
            "Write a text file in the selected workspace. Use expected_sha256 when replacing a known file.",
            WriteFile,
            write,
            True,
        ),
        (
            "workspace_run",
            "Run an argument-array command in the prepared isolated CPU workspace. Network is off; no host paths or credentials. Returns a job; wait for its result.",
            Run,
            run,
            True,
        ),
        (
            "workspace_stop",
            "Stop the selected workspace command. Previously saved files are kept.",
            WorkspaceID,
            stop,
            True,
        ),
    ):
        tools.add(name, description, schema, handler, mutates=mutation)
