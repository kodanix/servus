from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class AssetFile(Strict):
    name: str = Field(min_length=1, max_length=300)
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")
    bytes: int = Field(ge=0, le=512 * 1024**3)


class Source(Strict):
    type: Literal["huggingface", "binding", "provider"]
    repo: str | None = Field(default=None, pattern=r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")
    revision: str | None = Field(default=None, pattern=r"^[0-9a-f]{40,64}$")
    filename: str | None = Field(default=None, max_length=300)
    remote_model_id: str | None = Field(default=None, min_length=1, max_length=200)


class Dependency(Strict):
    id: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,64}$")
    kind: Literal["image_model", "text_model", "lora", "provider_model"]
    name: str = Field(default="Model", max_length=100)
    source: Source
    family: str | None = Field(default=None, max_length=60)
    license: str = Field(default="Not specified", max_length=200)
    size_bytes: int | None = Field(default=None, ge=0, le=512 * 1024**3)
    files: list[AssetFile] = Field(default_factory=list, max_length=2000)


class Binding(Strict):
    type: Literal["project", "workspace", "agent", "provider"]
    name: str = Field(default="", max_length=100)


class Definition(Strict):
    id: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,64}$")
    kind: Literal["agent", "skill", "mcp", "environment"]
    name: str = Field(min_length=1, max_length=100)
    content: dict | str


class Lock(Strict):
    version: Literal[1] = 1
    dependencies: list[Dependency] = Field(default_factory=list, max_length=100)
    files: list[AssetFile] = Field(default_factory=list, max_length=300)


class Package(Strict):
    format: Literal["servus-workflow"]
    format_version: Literal[1] = 1
    resolution: Literal["locked", "unlocked"] = "locked"
    workflow: dict
    dependencies: list[Dependency] = Field(default_factory=list, max_length=100)
    bindings_required: dict[str, Binding] = Field(default_factory=dict, max_length=100)
    definitions: list[Definition] = Field(default_factory=list, max_length=100)
    lock: Lock | None = None
    description: str = Field(default="", max_length=2000)
    metadata: dict = Field(default_factory=dict, max_length=40)


class Upload(Strict):
    content: str = Field(min_length=1, max_length=24 * 1024 * 1024)
    filename: str = Field(default="workflow.json", max_length=200)


class ImportOptions(Strict):
    bindings: dict[str, str] = Field(default_factory=dict, max_length=200)
    download_missing: bool = False

    @field_validator("bindings")
    @classmethod
    def small_values(cls, values):
        if any(len(k) > 100 or len(v) > 300 for k, v in values.items()):
            raise ValueError("A binding is too long.")
        return values


class ExportOptions(Strict):
    workflow: dict
    workflow_id: str | None = Field(default=None, max_length=100)
    bundle: bool = False
