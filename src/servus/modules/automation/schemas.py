from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from servus.core.model_execution import ContextOptions

Kind = Literal[
    "models",
    "filter",
    "labels",
    "groups",
    "tag",
    "collection",
    "prompts",
    "generate",
    "favorites",
    "template",
    "text",
    "save_text",
    "agent",
    "workspace",
]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Position(Strict):
    x: float = Field(default=0, ge=-100000, le=100000)
    y: float = Field(default=0, ge=-100000, le=100000)


class Node(Strict):
    id: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,64}$")
    kind: Kind
    version: Literal[1] = 1
    position: Position = Field(default_factory=Position)
    config: dict = Field(default_factory=dict)


class Edge(Strict):
    id: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,80}$")
    source: str = Field(max_length=64)
    target: str = Field(max_length=64)
    source_port: str | None = Field(default=None, max_length=40)
    target_port: str | None = Field(default=None, max_length=40)


class Workflow(Strict):
    name: str = Field(min_length=1, max_length=80)
    nodes: list[Node] = Field(min_length=1, max_length=20)
    edges: list[Edge] = Field(default_factory=list, max_length=40)
    schema_version: Literal[1, 2] = 1
    dedicated_environment: bool = False  # Missing in legacy graphs; new UI/assistant drafts enable it.

    @field_validator("name")
    @classmethod
    def nonblank(cls, value):
        if not value.strip():
            raise ValueError("Give this automation a name.")
        return value.strip()


class ModelsConfig(Strict):
    ids: list[str] = Field(default_factory=list, max_length=500)


class EmptyConfig(Strict):
    pass


class FilterConfig(Strict):
    family: Literal["", "sd", "sdxl", "flux"] = ""
    kind: Literal["", "model", "lora"] = ""
    source: Literal["", "huggingface", "local", "training"] = ""
    tag: str = Field(default="", max_length=60)


class GroupsConfig(Strict):
    dimensions: list[Literal["architecture", "type", "style", "source"]] = Field(
        default=["architecture", "type", "style", "source"], min_length=1, max_length=4
    )


class TagConfig(Strict):
    labels: list[str] = Field(default_factory=list, max_length=24)

    @field_validator("labels")
    @classmethod
    def bounded(cls, values):
        if any(not value.strip() or len(value) > 40 for value in values):
            raise ValueError("Labels must contain 1–40 characters.")
        return [value.strip() for value in values]


class CollectionConfig(Strict):
    name: str = Field(default="", max_length=60)


class PromptsConfig(Strict):
    prompts: list[str] = Field(default_factory=list, max_length=20)

    @field_validator("prompts")
    @classmethod
    def bounded(cls, values):
        if any(len(value) > 8000 for value in values):
            raise ValueError("Each prompt must be under 8,000 characters.")
        return [value.strip() for value in values if value.strip()]


class GenerateConfig(Strict):
    project_id: str = ""
    model_id: str = ""
    negative_prompt: str = Field(default="", max_length=8000)
    aspect: Literal["square", "landscape", "portrait"] = "square"
    quality: Literal["quick", "balanced", "best"] = "quick"
    count: int = Field(default=1, ge=1, le=4)
    seed: int | None = Field(default=None, ge=0, le=2**32 - 1)
    lora_id: str | None = None
    lora_strength: float = Field(default=0.8, ge=0, le=2)


class FavoritesConfig(Strict):
    favorite: bool = True


class TemplateConfig(Strict):
    template: str = Field(default="{input}", min_length=1, max_length=8000)

    @field_validator("template")
    @classmethod
    def placeholder(cls, value):
        if "{input}" not in value:
            raise ValueError("Include {input} where each incoming text belongs.")
        return value


class TextConfig(Strict, ContextOptions):
    model_id: str = ""
    model_ref: dict | None = None
    system_prompt: str = Field(default="You are a helpful assistant.", max_length=8000)
    temperature: float = Field(default=0.7, ge=0, le=2)
    max_tokens: int = Field(default=512, ge=32, le=32768)
    context_window: int = Field(default=4096, ge=1024, le=1048576)


class AgentConfig(Strict):
    agent_id: str = Field(default="", max_length=100)
    project_id: str = Field(default="", max_length=100)
    workspace_id: str = Field(default="", max_length=100)


class WorkspaceConfig(Strict):
    workspace_id: str = Field(default="", max_length=100)
    project_id: str = Field(default="", max_length=100)
    filename: str = Field(default="task.py", pattern=r"^[a-zA-Z0-9_-]{1,80}\.(py|js|mjs)$")
    argv: list[str] = Field(default=["python", "task.py"], min_length=1, max_length=20)

    @field_validator("argv")
    @classmethod
    def bounded_argv(cls, value):
        if any(not arg or len(arg) > 500 or "\x00" in arg for arg in value):
            raise ValueError("Use short, nonempty command arguments.")
        return value


class SaveTextConfig(Strict):
    project_id: str = ""
    filename: str = Field(default="result", pattern=r"^[a-zA-Z0-9_-]{1,60}$")


class Organization(TagConfig):
    collections: list[str] = Field(default_factory=list, max_length=24)

    @field_validator("collections")
    @classmethod
    def valid_names(cls, values):
        if any(not value.strip() or len(value) > 60 for value in values):
            raise ValueError("Collection names must contain 1–60 characters.")
        return [value.strip() for value in values]


CONFIGS = {
    "models": ModelsConfig,
    "filter": FilterConfig,
    "labels": EmptyConfig,
    "groups": GroupsConfig,
    "tag": TagConfig,
    "collection": CollectionConfig,
    "prompts": PromptsConfig,
    "generate": GenerateConfig,
    "favorites": FavoritesConfig,
    "template": TemplateConfig,
    "text": TextConfig,
    "save_text": SaveTextConfig,
    "agent": AgentConfig,
    "workspace": WorkspaceConfig,
}
