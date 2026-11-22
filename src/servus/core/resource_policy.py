"""Shared allocation targets, independent of a particular inference backend."""

import math
from dataclasses import dataclass
from typing import Literal

from pydantic import BaseModel, ConfigDict

ResourceLevel = Literal["low", "moderate", "high"]
TARGETS = {"low": 40, "moderate": 65, "high": 90}


class ResourcePreference(BaseModel):
    model_config = ConfigDict(extra="forbid")
    level: ResourceLevel = "moderate"


class ResourceStatus(ResourcePreference):
    memory_percent: int
    cpu_threads: int
    cpu_total: int
    targets: dict[str, int]


@dataclass(frozen=True)
class ResourcePolicy:
    level: ResourceLevel = "moderate"

    @property
    def percent(self):
        return TARGETS[self.level]

    def threads(self, available):
        return max(1, math.floor(max(1, available) * self.percent / 100))

    def memory_bytes(self, total, available, reserve):
        return max(0, min(total * self.percent // 100, available - reserve))
