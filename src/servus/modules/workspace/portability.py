"""Backup data is portable; credentials and execution authority are not."""

import copy
from pathlib import Path

PROVIDER_FIELDS = {
    "id",
    "name",
    "kind",
    "endpoint",
    "local_endpoint",
    "models",
    "concurrency",
    "monthly_budget_usd",
    "created_at",
    "updated_at",
    "storage",
}
PRIVATE_IDENTITIES = {"provider_identity", "sandbox-owner", "mail_identity"}


def portable_record(kind, original):
    record = copy.deepcopy(original)
    if kind == "settings" and record["id"] in PRIVATE_IDENTITIES:
        return None
    if kind == "provider_connection":
        record = {k: v for k, v in record.items() if k in PROVIDER_FIELDS}
        record.update(enabled=False, last_verified_at=None, verified_models=[])
    if kind == "mail_connection":
        allowed = {"id", "project_id", "name", "host", "port", "username", "folder", "storage", "created_at"}
        record = {key: value for key, value in record.items() if key in allowed}
        record.update(enabled=False)
    if kind == "credential_cleanup":
        return None
    if kind == "settings" and record["id"] == "assistant":
        record.update(mcp_enabled=False, token_hash=None)
    return record


def restored_record(kind, original, owner_id):
    record = portable_record(kind, original)
    if record is None:
        return None
    if kind == "sandbox":
        record.update(
            owner_id=owner_id,
            container_name=None,
            job_id=None,
            image_digest=None,
            engine=None,
            status="stopped",
            assistant_enabled=False,
            message="Restored saved files. Prepare the environment and allow assistant access when ready.",
        )
    if kind == "chat":
        record.update(workspace_id=None, assistant_enabled=False, mcp_tools=[])
    if kind == "agent":
        record.update(enabled=False, workspace_id=None, tools=[], mcp_tools=[])
    if kind == "task":
        record.update(enabled=False, schedule={**record.get("schedule", {}), "enabled": False}, next_due_at=None)
    if kind == "task_source":
        record.update(enabled=False)
    if kind == "repository":
        record.update(source_enabled=False)
    if kind == "document" and record.get("status") in {"queued", "indexing"}:
        record.update(status="failed", error="Indexing was interrupted at backup. Reindex this document.")
    if kind == "mcp_connection":
        record.update(enabled=False, workspace_id=None, allowed_tools=[], confirmation_tools=[])
    if kind == 'extension_approval' and record.get('status') in {'pending', 'running'}:
        record.update(status='revoked', message='Restored actions require a new request and fresh approval.')
    if kind == "provider_usage" and record.get("status") == "reserved":
        record["status"] = "outcome_unknown"
    if kind in {"job", "agent_run", "sandbox_run", "automation_run", "task_run"} and record.get("status") in {
        "queued",
        "running",
        "reconciling",
    }:
        external = kind in {"agent_run", "sandbox_run"} or record.get("lane") in {"provider", "container"}
        record.update(
            status="outcome_unknown" if external else "failed",
            interrupted=True,
            message="Interrupted at backup. Review saved results before starting new work.",
        )
    return record


def mirror_documents(kind, record, target, records):
    """Only known Servus metadata is rewritten. User artifacts remain byte-for-byte intact."""
    data = target / "data"
    destination = None
    folders = {
        "project": "project.json",
        "chat": "chat.json",
        "dataset": "dataset.json",
        "training": "run.json",
        "automation_run": "run.json",
        "agent_run": "run.json",
        "sandbox": "workspace.json",
        "document": "document.json",
        "repository": "repository.json",
    }
    collections = {
        "agent": "agents",
        "profile": "profiles",
        "benchmark": "benchmarks",
        "workflow": "automations/workflows",
        "workflow_package": "automations/packages",
    }
    if kind in folders and record.get("folder"):
        destination = Path(record["folder"]) / folders[kind]
    elif kind in collections:
        destination = data / collections[kind] / (record["id"] + ".json")
    elif kind == "hardware_benchmark":
        destination = data / "benchmarks" / ("hardware-" + record["id"] + ".json")
    elif kind == "mcp_connection":
        destination = data / 'extensions' / f"mcp-{record['id']}.json"
    elif kind == "skill":
        destination = data / "extensions/skills" / record["id"] / "binding.json"
        record = {k: v for k, v in record.items() if k != "content"}
    elif kind == "sandbox_run":
        owner = records.get(("sandbox", record.get("workspace_id")))
        if owner:
            destination = Path(owner["folder"]) / "runs" / (record["id"] + ".json")
    elif kind == "output":
        owner = records.get(("project", record.get("project_id")))
        if owner and record.get("filename"):
            destination = (Path(owner["folder"]) / "outputs" / record["filename"]).with_suffix(".json")
    elif kind in {"task", "task_run"}:
        owner = records.get(("project", record.get("project_id")))
        if owner:
            destination = Path(owner["folder"]) / "tasks" / f"{kind}-{record['id']}.json"
    elif kind == "repository_patch":
        owner = records.get(("repository", record.get("repository_id")))
        if owner:
            destination = Path(owner["folder"]) / "patches" / (record["id"] + ".json")
    result = [(destination, record)] if destination else []
    if kind == "automation_run" and record.get("workflow"):
        result.append((Path(record["folder"]) / "workflow.json", record["workflow"]))
    return result
