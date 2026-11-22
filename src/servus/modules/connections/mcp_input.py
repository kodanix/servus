"""Saved tasks may read only a specifically selected, model-allowed MCP tool."""

import json

from servus.core.config import UserError
from servus.modules.extensions.policies import requires_confirmation
from servus.modules.extensions.schemas import ToolCall


class MCPInputs:
    def __init__(self, store, extensions):
        self.store, self.extensions = store, extensions

    def available(self, model_id):
        result = []
        for tool in self.extensions.available(model_id):
            connection = self.store.get("mcp_connection", tool["connection_id"])
            hints = tool.get("annotations") or {}
            if not isinstance(hints, dict):
                continue
            if (
                hints.get("readOnlyHint") is not True
                or requires_confirmation(tool, connection)
                or connection.get("transport") == "sandbox"
            ):
                continue
            result.append(
                {
                    "source_id": connection["id"] + ":" + tool["name"],
                    "name": connection["name"] + " / " + tool["name"],
                    "description": tool.get("description", ""),
                    "input_schema": tool.get("inputSchema", {}),
                }
            )
        return result

    def task_input(self, config, project_id, context):
        run = self.store.get("task_run", context.record["payload"]["run_id"])
        task = self.store.get("task", run["task_id"])
        if (
            run["project_id"] != project_id
            or task["project_id"] != project_id
            or not task.get("enabled")
            or task.get("removed")
            or not any(
                item["kind"] == "mcp"
                and item["source_id"] == config["source_id"]
                and (item.get("query") or "{}") == (config.get("query") or "{}")
                for item in task["input_sources"]
            )
        ):
            raise UserError("This task no longer has access to the selected MCP input.")
        model_id = run["snapshot"].get("model", {}).get("id")
        allowed = next(
            (item for item in self.available(model_id) if item["source_id"] == config["source_id"]), None
        )
        if not allowed:
            raise UserError("Choose an enabled, model-allowed read-only MCP tool in the task inputs.")
        try:
            arguments = json.loads(config.get("query") or "{}")
            if not isinstance(arguments, dict):
                raise ValueError()
        except (ValueError, TypeError):
            raise UserError("MCP task input arguments must be a JSON object.") from None
        connection_id, tool = config["source_id"].split(":", 1)
        context.check()
        result = self.extensions.call(
            model_id,
            ToolCall(connection_id=connection_id, tool=tool, arguments=arguments),
            {"source": "task", "task_run_id": run["id"], "project_id": project_id},
        )
        context.check()
        if result.get("confirmation_required"):
            raise UserError("This MCP tool requires confirmation and cannot be an unattended task input.")
        text = json.dumps(result, ensure_ascii=False)
        partial = len(text) > 24000
        if partial:
            note = "Partial MCP response preview. Omitted content is unknown; narrow the tool arguments for more detail.\n"
            text = note + text[: 24000 - len(note)]
        return {
            "text": text,
            "sources": [
                {
                    "kind": "mcp",
                    "id": config["source_id"],
                    "name": allowed["name"],
                    "locator": "Read-only tool response (partial preview)"
                    if partial
                    else "Read-only tool response",
                    "preview_only": partial,
                }
            ],
        }
