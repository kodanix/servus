"""User-owned run budgets, separate from model memory and reply length."""

from pydantic import BaseModel, Field

DEFAULT_ASSISTANT_STEPS = 32
MAX_ASSISTANT_STEPS = 128


class AssistantLimits(BaseModel):
    assistant_max_steps: int = Field(default=DEFAULT_ASSISTANT_STEPS, ge=1, le=MAX_ASSISTANT_STEPS)
    assistant_max_seconds: int = Field(default=1800, ge=60, le=14400)


class AssistantLimitsPatch(BaseModel):
    assistant_max_steps: int | None = Field(default=None, ge=1, le=MAX_ASSISTANT_STEPS)
    assistant_max_seconds: int | None = Field(default=None, ge=60, le=14400)
