from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import Field, field_validator, model_validator

from servus.core.model_execution import ContextOptions, ModelRef
from servus.modules.chat.schemas import Strict

TaskKind = Literal[
    "writing",
    "translation",
    "document_answer",
    "document_compare",
    "notes",
    "proposal",
    "table_review",
    "receipt_review",
    "recurring_report",
    "workflow",
]


class Schedule(Strict):
    enabled: bool = False
    mode: Literal["interval", "daily", "watch"] = "interval"
    interval_minutes: int = Field(default=60, ge=1, le=10080)
    local_time: str = Field(default="09:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    timezone: str = Field(default="UTC", min_length=1, max_length=100)

    @field_validator("timezone")
    @classmethod
    def valid_zone(cls, value):
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError) as exc:
            raise ValueError("Choose an available IANA time zone, such as Europe/Budapest or UTC.") from exc
        return value


class TaskSettings(Strict, ContextOptions):
    context_window: int = Field(default=8192, ge=1024, le=2000000)
    max_tokens: int = Field(default=2048, ge=32, le=131072)
    temperature: float = Field(default=0.2, ge=0, le=1.5)


class InputSource(Strict):
    kind: Literal["folder", "imap", "repository", "mcp"]
    source_id: str = Field(min_length=1, max_length=200)
    query: str = Field(default="", max_length=1000)
    max_items: int = Field(default=20, ge=1, le=25)


class TaskDefinition(Strict):
    name: str = Field(min_length=1, max_length=100)
    project_id: str = Field(min_length=1, max_length=200)
    kind: TaskKind = "writing"
    model_id: str | None = Field(default=None, max_length=500)
    model_ref: ModelRef | None = None
    instructions: str = Field(default="", max_length=8000)
    input_text: str = Field(default="", max_length=40000)
    document_ids: list[str] = Field(default_factory=list, max_length=40)
    input_sources: list[InputSource] = Field(default_factory=list, max_length=4)
    workflow_id: str | None = Field(default=None, max_length=200)
    settings: TaskSettings = Field(default_factory=TaskSettings)
    schedule: Schedule = Field(default_factory=Schedule)
    pinned: bool = False
    enabled: bool = True

    @field_validator("name")
    @classmethod
    def not_blank(cls, value):
        if not value.strip():
            raise ValueError("Give the task a name.")
        return value.strip()

    @model_validator(mode="after")
    def watch_requires_folder(self):
        if self.kind == "workflow" and (self.document_ids or self.input_sources or self.input_text.strip()):
            raise ValueError(
                "Workflow tasks use the saved graph inputs. Edit those in Automation instead of adding separate task inputs."
            )
        if (
            self.schedule.enabled
            and self.schedule.mode == "watch"
            and not any(s.kind == "folder" for s in self.input_sources)
        ):
            raise ValueError("Authorize a folder input before watching for changes.")
        return self


class RunTask(Strict):
    input_text: str | None = Field(default=None, max_length=40000)
    document_ids: list[str] | None = Field(default=None, max_length=40)


class FolderGrant(Strict):
    project_id: str = Field(min_length=1, max_length=200)
    path: str = Field(min_length=1, max_length=2000)


class SaveChatTask(Strict):
    chat_id: str
    message_id: str
    project_id: str
    name: str = Field(default="Saved conversation task", min_length=1, max_length=100)


class DeleteTask(Strict):
    confirmation: str = Field(min_length=1, max_length=100)
