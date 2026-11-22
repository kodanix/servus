"""Project lifecycle rules shared by HTTP, automation and assistant actions."""

from collections.abc import Iterable, Mapping
from typing import Any

from servus.core.config import UserError

ACTIVE_JOB_STATES = frozenset({"queued", "running"})


def require_active(project: Mapping[str, Any]) -> None:
    if project.get("archived"):
        raise UserError("Restore this project before starting new work.")


def require_idle(project_id: str, jobs: Iterable[Mapping[str, Any]]) -> None:
    if any(job.get("project_id") == project_id and job["status"] in ACTIVE_JOB_STATES for job in jobs):
        raise UserError("Wait for this project's work to finish, or stop it before archiving.")
