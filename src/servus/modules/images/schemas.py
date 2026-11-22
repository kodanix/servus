from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class FavoriteUpdate(BaseModel):
    favorite: bool


class GenerateRequest(BaseModel):
    model_id: str
    prompt: str = Field(min_length=1, max_length=8000)
    negative_prompt: str = Field(default="", max_length=8000)
    aspect: Literal["square", "landscape", "portrait"] = "square"
    quality: Literal["quick", "balanced", "best"] = "balanced"
    count: int = Field(default=1, ge=1, le=4)
    seed: int | None = Field(default=None, ge=0, le=2**32 - 1)
    lora_id: str | None = None
    lora_strength: float = Field(default=0.8, ge=0, le=2)

    @field_validator("prompt")
    @classmethod
    def nonblank(cls, value):
        value = value.strip()
        if not value:
            raise ValueError("Describe the image you want to make.")
        return value


class DraftRequest(GenerateRequest):
    model_id: str = ""
    prompt: str = Field(default="", max_length=8000)

    @field_validator("prompt")
    @classmethod
    def nonblank(cls, value):
        return value


class Selection(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ids: list[str] = Field(min_length=1, max_length=500)

    @field_validator("ids")
    @classmethod
    def unique(cls, values):
        if len(set(values)) != len(values):
            raise ValueError("Select each image only once.")
        return values


class Favorites(Selection):
    favorite: bool


class Delete(Selection):
    confirmation: str
