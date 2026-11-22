"""Project intent shared by HTTP, assistant tools and portable metadata."""

from typing import Literal

ProjectTemplateID = Literal["text-to-image", "speech-to-text", "text-to-speech", "custom"]
