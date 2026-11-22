from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Organized(Input):
    group: str = Field(default="", max_length=60)
    tags: list[str] = Field(default_factory=list, max_length=12)

    @field_validator("group")
    @classmethod
    def clean_group(cls, value):
        return value.strip()

    @field_validator("tags")
    @classmethod
    def clean_tags(cls, values):
        result, seen = [], set()
        for value in values:
            value = value.strip()
            if len(value) > 40:
                raise ValueError("Tags must be at most 40 characters.")
            if value and value.casefold() not in seen:
                result.append(value)
                seen.add(value.casefold())
        return result


class Skill(Organized):
    name: str = Field(min_length=1, max_length=80)
    description: str = Field(default="", max_length=500)
    content: str = Field(min_length=1, max_length=24000)
    enabled: bool = False
    model_ids: list[str] = Field(default_factory=list, max_length=100)


class Source(Input):
    source: str = Field(min_length=1, max_length=1000)
    kind: Literal["skill", "mcp"] = "skill"


class Connection(Organized):
    name: str = Field(min_length=1, max_length=80)
    description: str = Field(default="", max_length=500)
    transport: Literal["http", "stdio", "sandbox"] = "http"
    workspace_id: str | None = Field(default=None, max_length=100)
    url: str = Field(default="", max_length=1000)
    command: str = Field(default="", max_length=1000)
    args: list[str] = Field(default_factory=list, max_length=40)
    cwd: str | None = Field(default=None, max_length=1000)
    token_env: str = Field(default="", max_length=100)
    enabled: bool = False
    model_ids: list[str] = Field(default_factory=list, max_length=100)
    allowed_tools: list[str] = Field(default_factory=list, max_length=100)
    confirmation_tools: list[str] = Field(default_factory=list, max_length=100)


class ToolCall(Input):
    connection_id: str = Field(min_length=1, max_length=100)
    tool: str = Field(min_length=1, max_length=200)
    arguments: dict = Field(default_factory=dict)


class Confirmation(Input):
    confirmation: str = Field(min_length=1, max_length=200)


class Enabled(Input):
    enabled: bool
