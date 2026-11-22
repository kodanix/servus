"""Stable identifiers and UTC timestamps shared by feature records."""

import uuid
from datetime import UTC, datetime


def now() -> str:
    return datetime.now(UTC).isoformat()


def uid() -> str:
    return uuid.uuid4().hex
