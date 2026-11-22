from typing import Literal

from pydantic import BaseModel, Field


class HubSource(BaseModel):
    source: str = Field(min_length=3, max_length=500)
    token: str | None = Field(default=None, max_length=500, repr=False)


class HubImport(HubSource):
    filename: str | None = Field(default=None, max_length=500)
    kind: Literal["model", "lora"] = "model"
    family: Literal["auto", "sd", "sdxl", "flux"] = "auto"


class LocalImport(BaseModel):
    path: str = Field(min_length=1, max_length=1000)
    kind: Literal["model", "lora"] = "model"
    family: Literal["auto", "sd", "sdxl", "flux"] = "auto"


class HubSearchResult(BaseModel):
    id: str
    downloads: int
    license: str
