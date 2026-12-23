from pydantic import BaseModel, ConfigDict, Field, field_validator

from servus.core.assistant_limits import AssistantLimits, AssistantLimitsPatch
from servus.core.model_execution import ContextOptions, ContextPatch, ModelRef
from servus.core.model_execution import GgufSettings as GgufSettings


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class HubModel(Strict):
    source: str = Field(min_length=3, max_length=500)
    token: str | None = Field(default=None, max_length=500, repr=False)
    filename: str | None = Field(default=None, max_length=500)
    runtime_config: GgufSettings = Field(default_factory=GgufSettings)


class LocalModel(Strict):
    path: str = Field(min_length=1, max_length=1000)
    runtime_config: GgufSettings = Field(default_factory=GgufSettings)


class ChatCreate(Strict, ContextOptions, AssistantLimits):
    title: str = Field(default="New chat", min_length=1, max_length=100)
    model_id: str | None = None
    model_ref: ModelRef | None = None
    workspace_id: str | None = None
    web_project_id: str | None = None
    # Left out: on, so a new chat can act straight away.
    assistant_enabled: bool | None = None
    skill_ids: list[str] | None = Field(default=None, max_length=100)


class ChatUpdate(Strict, ContextPatch, AssistantLimitsPatch):
    web_project_id: str | None = None
    skill_ids: list[str] | None = Field(default=None, max_length=100)
    mcp_tools: list[str] | None = Field(default=None, max_length=200)
    assistant_enabled: bool | None = None
    title: str | None = Field(default=None, min_length=1, max_length=100)
    model_id: str | None = None
    model_ref: ModelRef | None = None
    workspace_id: str | None = None
    context_chat_ids: list[str] | None = Field(default=None, max_length=4)
    system_prompt: str | None = Field(default=None, max_length=4000)
    temperature: float | None = Field(default=None, ge=0, le=1.5)
    max_tokens: int | None = Field(default=None, ge=32, le=131072)
    archived: bool | None = None

    @field_validator("title")
    @classmethod
    def nonblank(cls, value):
        if value is not None and not value.strip():
            raise ValueError("Give the chat a name.")
        return value.strip() if value else value


class Send(Strict):
    content: str = Field(min_length=1, max_length=20000)
    attachment_ids: list[str] = Field(default_factory=list, max_length=4)
    document_ids: list[str] = Field(default_factory=list, max_length=12)
    file_ids: list[str] = Field(default_factory=list, max_length=10)
    project_id: str | None = Field(default=None, max_length=100)

    @field_validator("content")
    @classmethod
    def nonblank(cls, value):
        if not value.strip():
            raise ValueError("Write a message first.")
        return value.strip()


class CopyChat(Strict):
    message_id: str | None = None
    title: str | None = Field(default=None, min_length=1, max_length=100)


class DeleteChat(Strict):
    confirmation: str = Field(min_length=1, max_length=100)
    # Also the files and pictures that were made or added in this chat.
    files: bool = False


class Revise(Strict):
    message_id: str
    content: str | None = Field(default=None, min_length=1, max_length=20000)
