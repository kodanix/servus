from typing import Literal

from pydantic import Field, SecretStr, field_validator

from servus.modules.chat.schemas import Strict


class MailConnection(Strict):
    project_id: str = Field(min_length=1, max_length=100)
    name: str = Field(min_length=1, max_length=80)
    host: str = Field(min_length=3, max_length=253, pattern=r"^[a-zA-Z0-9.-]+$")
    port: int = Field(default=993, ge=1, le=65535)
    username: str = Field(min_length=1, max_length=320)
    password: SecretStr = Field(min_length=1, max_length=2000, repr=False)
    folder: str = Field(default="INBOX", min_length=1, max_length=200)
    storage: Literal["session", "system"] = "session"
    enabled: bool = True

    @field_validator("username", "folder")
    @classmethod
    def no_controls(cls, value):
        if any(ord(char) < 32 for char in value):
            raise ValueError("Mailbox fields cannot contain control characters.")
        return value

    @field_validator("password")
    @classmethod
    def password_controls(cls, value):
        if any(ord(char) < 32 for char in value.get_secret_value()):
            raise ValueError("An app password cannot contain control characters.")
        return value


class ConnectionEnabled(Strict):
    enabled: bool


class ConnectionDelete(Strict):
    confirmation: str = Field(min_length=1, max_length=80)
