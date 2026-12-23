from typing import Literal

from pydantic import Field, field_validator

from servus.modules.chat.schemas import Strict


class VocabularyCorrection(Strict):
    heard: str = Field(min_length=1, max_length=80)
    replacement: str = Field(min_length=1, max_length=80)

    @field_validator("heard", "replacement")
    @classmethod
    def meaningful_text(cls, value):
        value = value.strip()
        if not value:
            raise ValueError("Enter a word or phrase.")
        return value


class SpeechSettings(Strict):
    model: Literal["base", "small", "large"] = "small"
    warm_seconds: int = Field(default=60, ge=0, le=300)
    hotwords: str = Field(default="", max_length=1000)
    use_draft_context: bool = True
    corrections_enabled: bool = False
    corrections: list[VocabularyCorrection] = Field(default_factory=list, max_length=64)
    voice_commands: bool = False
