"""One durable resource preference shared by the UI and model processes."""

import os

from servus.core.config import UserError
from servus.core.resource_policy import TARGETS, ResourcePolicy, ResourcePreference


class ResourceSettings:
    def __init__(self, store):
        self.store = store

    def policy(self):
        try:
            value = self.store.get("settings", "resources")
        except UserError:
            value = {}
        level = value.get("level", "moderate")
        return ResourcePolicy(level if level in TARGETS else "moderate")

    def status(self):
        policy = self.policy()
        cores = os.cpu_count() or 1
        return {
            "level": policy.level,
            "memory_percent": policy.percent,
            "cpu_threads": policy.threads(cores),
            "cpu_total": cores,
            "targets": dict(TARGETS),
        }

    def update(self, request: ResourcePreference):
        self.store.put("settings", {"id": "resources", **request.model_dump()})
        return self.status()
