from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Dependency(Strict):
    filename: str = Field(min_length=1, max_length=160)
    url: str = Field(min_length=1, max_length=2000)
    sha256: str = Field(pattern=r"^[a-f0-9]{64}$")


class Recipe(Strict):
    template: Literal["python", "node"] = "python"
    engine: Literal["auto", "podman", "docker"] = "auto"
    cpus: float = Field(default=1, ge=0.5, le=4)
    memory_mb: int = Field(default=512, ge=256, le=4096)
    scratch_mb: int = Field(default=64, ge=16, le=256)
    timeout_seconds: int = Field(default=60, ge=5, le=600)
    dependencies: list[Dependency] = Field(default_factory=list, max_length=30)


class CreateWorkspace(Strict):
    project_id: str = Field(min_length=1, max_length=100)
    name: str = Field(default="Code workspace", min_length=1, max_length=80)
    recipe: Recipe = Field(default_factory=Recipe)
    assistant_enabled: bool = False


class ConfigureWorkspace(Strict):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    assistant_enabled: bool | None = None
    recipe: Recipe | None = None


class FileWrite(Strict):
    path: str = Field(min_length=1, max_length=240)
    content: str = Field(max_length=512 * 1024)
    expected_sha256: str | None = None


class RunRequest(Strict):
    argv: list[str] = Field(min_length=1, max_length=40)
    timeout_seconds: int | None = Field(default=None, ge=5, le=600)

    @field_validator("argv")
    @classmethod
    def arguments(cls, values):
        if any(not isinstance(v, str) or not v or "\x00" in v or len(v) > 8000 for v in values):
            raise ValueError("Use nonempty command arguments without NUL characters.")
        return values


class ConfirmDelete(Strict):
    confirmation: str = Field(max_length=100)
