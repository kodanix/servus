from typing import Literal

from pydantic import BaseModel, Field, field_validator


class DatasetCreate(BaseModel):
    project_id: str
    path: str = Field(min_length=1, max_length=1000)
    name: str = Field(min_length=1, max_length=80)
    default_caption: str = Field(default="", max_length=1000)

    @field_validator("name", "path")
    @classmethod
    def nonblank(cls, value):
        if not value.strip():
            raise ValueError("Enter a name and an image folder.")
        return value.strip()


class CaptionUpdate(BaseModel):
    captions: dict[str, str] = Field(max_length=200)

    @field_validator("captions")
    @classmethod
    def bounded(cls, value):
        if any(len(caption) > 1000 for caption in value.values()):
            raise ValueError("Keep each caption under 1,000 characters.")
        return {key: caption.strip() for key, caption in value.items()}


class TrainingCreate(BaseModel):
    project_id: str
    model_id: str
    dataset_id: str
    name: str = Field(min_length=1, max_length=80)
    steps: int = Field(default=500, ge=1, le=10000)
    resolution: Literal[512, 768, 1024] = 512
    rank: Literal[4, 8, 16, 32] = 8
    learning_rate: float = Field(default=0.0001, ge=0.000001, le=0.001)
    gradient_accumulation: int = Field(default=1, ge=1, le=8)
    seed: int = Field(default=42, ge=0, le=2**32 - 1)
    save_every: int = Field(default=100, ge=1, le=1000)

    @field_validator("name")
    @classmethod
    def nonblank(cls, value):
        if not value.strip():
            raise ValueError("Give your LoRA a name.")
        return value.strip()
