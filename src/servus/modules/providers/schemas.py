from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class ProviderModel(Strict):
    id: str = Field(min_length=1, max_length=200, pattern=r"^[^\s\x00-\x1f]+$")
    name: str = Field(default="", max_length=100)
    context_window: int = Field(default=8192, ge=1024, le=2000000)
    max_output_tokens: int = Field(default=4096, ge=32, le=131072)
    tools: bool = False
    temperature: bool = False
    input_per_million: float | None = Field(default=None, ge=0, le=100000)
    output_per_million: float | None = Field(default=None, ge=0, le=100000)


class Connection(Strict):
    name: str = Field(min_length=1, max_length=80)
    kind: Literal["openai", "compatible"] = "openai"
    endpoint: str = Field(default="https://api.openai.com/v1", max_length=1000)
    local_endpoint: bool = False
    enabled: bool = True
    models: list[ProviderModel] = Field(default_factory=list, max_length=100)
    concurrency: int = Field(default=2, ge=1, le=4)
    monthly_budget_usd: float | None = Field(default=None, gt=0, le=100000)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value):
        if not value.strip():
            raise ValueError("Give the connection a name.")
        return value.strip()

    @field_validator("models")
    @classmethod
    def unique_models(cls, values):
        if len({m.id for m in values}) != len(values):
            raise ValueError("Each model ID must be unique.")
        return values


class CreateConnection(Connection):
    api_key: str = Field(min_length=1, max_length=4096, repr=False)
    storage: Literal["system", "session"] = "system"


class ConnectService(Strict):
    service: str = Field(min_length=1, max_length=40)
    api_key: str = Field(default="", max_length=4096, repr=False)


class ReplaceKey(Strict):
    api_key: str = Field(min_length=1, max_length=4096, repr=False)
    storage: Literal["system", "session"] = "system"


class Enabled(Strict):
    enabled: bool


class ConfirmDelete(Strict):
    confirmation: str = Field(max_length=80)
