from typing import Literal

from pydantic import Field

from servus.modules.assistant.schemas import Args


class Search(Args):
    query: str = Field(min_length=2, max_length=500)
    limit: int = Field(default=5, ge=1, le=8)


class URL(Args):
    url: str = Field(min_length=8, max_length=4096)


class Download(URL):
    project_id: str | None = Field(default=None, max_length=100)
    filename: str | None = Field(default=None, max_length=120)
    max_bytes: int = Field(default=512 * 1024**2, ge=1, le=4 * 1024**3)


class BrowserAction(Args):
    action: Literal["click", "type", "select", "press", "scroll", "back"]
    snapshot_id: str = Field(min_length=1, max_length=40)
    element_id: str | None = Field(default=None, max_length=60)
    text: str = Field(default="", max_length=4000)
    key: Literal["Enter", "Tab", "Escape", "ArrowDown", "ArrowUp", "Space"] = "Enter"
    pixels: int = Field(default=600, ge=-1800, le=1800)


class ImageID(Args):
    attachment_id: str = Field(min_length=1, max_length=100)
