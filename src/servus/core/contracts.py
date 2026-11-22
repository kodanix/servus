"""Public HTTP response contracts; extensible metadata remains backwards compatible.

These models describe the wire format, not the on-disk catalogue schema. Optional
legacy image metadata is intentionally optional: old images remain readable.
"""

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from servus.core.model_execution import GgufSettings
from servus.core.project_templates import ProjectTemplateID
from servus.core.resource_policy import ResourceStatus


class Response(BaseModel):
    model_config = ConfigDict(extra="allow")


class ProjectResponse(Response):
    id: str
    name: str
    folder: str
    created_at: str
    updated_at: str
    image_count: int
    cover_id: str | None = None
    draft: dict[str, Any] = Field(default_factory=dict)
    archived: bool = False
    favorite_ids: list[str] = Field(default_factory=list)
    template_id: ProjectTemplateID = "text-to-image"
    brief: str = ""


class ProjectFolder(Response):
    path: str
    description: str


class ProjectTemplateResponse(Response):
    id: ProjectTemplateID
    title: str
    description: str
    setup_required: bool = False
    setup_note: str
    model_task: str | None = None
    folders: list[ProjectFolder]
    steps: list[str]


class OutputResponse(Response):
    id: str
    project_id: str
    filename: str
    created_at: str
    favorite: bool = False
    prompt: str | None = None
    negative_prompt: str | None = None
    model_name: str | None = None
    seed: int | None = None
    seconds: float | None = None
    settings: dict[str, Any] | None = None
    request: dict[str, Any] | None = None


class JobResponse(Response):
    id: str
    kind: str
    title: str
    status: Literal["queued", "running", "reconciling", "completed", "failed", "cancelled", "outcome_unknown"]
    progress: float
    message: str
    created_at: str
    project_id: str | None = None
    parent_job_id: str | None = None
    output_ids: list[str] = Field(default_factory=list)
    payload: dict[str, Any] | None = None
    result: Any = None
    can_retry: bool | None = None


class ModelLabel(Response):
    name: str
    category: str
    source: str


class ModelResponse(Response):
    id: str
    name: str
    path: str
    kind: Literal["model", "lora"]
    family: str
    license: str | None = None
    repo: str | None = None
    source: str | None = None
    labels: list[ModelLabel] = Field(default_factory=list)
    custom_labels: list[str] = Field(default_factory=list)
    collections: list[str] = Field(default_factory=list)


class TextModelResponse(Response):
    id: str
    name: str
    path: str
    family: str | None = None
    size_bytes: int | None = None
    format: str | None = None
    license: str | None = None
    repo: str | None = None
    backend: str | None = None
    context_window: int | None = None
    max_output_tokens: int | None = None
    runtime_config: GgufSettings | None = None


class ChatSettings(Response):
    context_mode: str = "auto"
    context_preference: Literal["balanced", "speed"] = "balanced"
    context_target: int = 65536
    context_limit: int | None = None
    auto_compact: bool = True
    memory_reserve_mb: int = 1024
    assistant_max_steps: int = 32
    assistant_max_seconds: int = 1800
    id: str
    title: str
    model_id: str | None = None
    model_ref: dict[str, Any] | None = None
    workspace_id: str | None = None
    web_project_id: str | None = None
    created_at: str
    updated_at: str
    archived: bool
    assistant_enabled: bool = False
    context_chat_ids: list[str] = Field(default_factory=list)
    system_prompt: str
    temperature: float
    max_tokens: int
    context_window: int
    skill_ids: list[str] | None = None
    mcp_tools: list[str] | None = None


class AssistantContextResponse(Response):
    input_tokens: int
    original_input_tokens: int
    context_window: int
    reserved_output_tokens: int
    omitted_turns: int
    compacted_tool_results: int
    context_sources: list[dict[str, Any]] = Field(default_factory=list)


class SkillEvidence(Response):
    id: str
    name: str
    sha256: str


class ChatMessageResponse(Response):
    id: str
    role: str
    content: str
    status: str
    created_at: str | None = None
    job_id: str | None = None
    error: str | None = None
    assistant_context: AssistantContextResponse | None = None
    finish_reason: str | None = None
    step_limit: int | None = None
    skills: list[SkillEvidence] = Field(default_factory=list)


class ChatResponse(ChatSettings):
    messages: list[ChatMessageResponse]


class ChatSummaryResponse(ChatSettings):
    message_count: int
    preview: str
    active: bool


class ChatPageResponse(Response):
    items: list[ChatSummaryResponse]
    next_cursor: str | None = None
    total: int


class ChatUpdatesResponse(Response):
    revision: str
    settings: ChatSettings
    order: list[str]
    messages: list[ChatMessageResponse]


class ChatFocusResponse(Response):
    chat_id: str
    chat_title: str
    model_id: str
    phase: Literal["waiting", "loading", "ready", "error", "unloaded"]
    error: str | None = None


class RuntimeResponse(Response):
    loaded_backend: str | None = None
    alive: bool
    busy: bool
    server_pid: int
    pid: int | None = None
    model_name: str | None = None
    loaded_kind: str | None = None
    active_job_id: str | None = None
    idle_seconds: int
    idle_minutes: int
    chat_focus: ChatFocusResponse | None = None
    rss_bytes: int | None = None
    gpu_allocated_bytes: int | None = None
    gpu_reserved_bytes: int | None = None
    gpu_peak_bytes: int | None = None


HTTP_CONTRACTS = (
    ResourceStatus,
    ProjectResponse,
    ProjectTemplateResponse,
    OutputResponse,
    JobResponse,
    ModelResponse,
    TextModelResponse,
    ChatResponse,
    ChatSummaryResponse,
    ChatPageResponse,
    ChatUpdatesResponse,
    RuntimeResponse,
)
