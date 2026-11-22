from typing import Literal

from pydantic import BaseModel


class FolderRequest(BaseModel):
    mode: Literal["folder", "file"] = "folder"


class Record(BaseModel):
    """JSON records have versioned, extensible metadata."""

    model_config = {"extra": "allow"}
    id: str


class SystemInfo(BaseModel):
    version: str
    device: str
    vram_gb: float | None
    runtime_ready: bool
    projects_dir: str
    data_dir: str
    free_gb: float
    token_available: bool


class PathResult(BaseModel):
    path: str | None


class Message(BaseModel):
    message: str
