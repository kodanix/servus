from pydantic import Field, field_validator

from servus.core.assistant_limits import AssistantLimits
from servus.core.model_execution import ContextOptions
from servus.modules.chat.schemas import Strict


class Profile(Strict, ContextOptions, AssistantLimits):
    name: str = Field(min_length=1, max_length=80)
    model_id: str = Field(min_length=1, max_length=700)
    system_prompt: str = Field(default="You are a helpful local assistant.", max_length=4000)
    temperature: float = Field(default=0.7, ge=0, le=1.5)
    max_tokens: int = Field(default=512, ge=32, le=131072)
    context_window: int = Field(default=4096, ge=1024, le=2000000)
    assistant_enabled: bool = False
    skill_ids: list[str] = Field(default_factory=list, max_length=100)
    mcp_tools: list[str] = Field(default_factory=list, max_length=200)

    @field_validator("name")
    @classmethod
    def name_not_blank(cls, value):
        if not value.strip():
            raise ValueError("Give the profile a name.")
        return value.strip()


class Apply(Strict):
    chat_id: str | None = None


class Delete(Strict):
    confirmation: str
