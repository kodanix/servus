from pydantic import BaseModel, Field, field_validator

from servus.core.project_templates import ProjectTemplateID


class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    parent_folder: str | None = Field(default=None, max_length=1000)
    template_id: ProjectTemplateID = "text-to-image"
    brief: str = Field(default="", max_length=2000)

    @field_validator("name")
    @classmethod
    def nonblank(cls, value):
        value = value.strip()
        if not value:
            raise ValueError("Give your project a name.")
        return value


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    archived: bool | None = None
    brief: str | None = Field(default=None, max_length=2000)

    @field_validator("name")
    @classmethod
    def nonblank(cls, value):
        if value is not None:
            value = value.strip()
            if not value:
                raise ValueError("Give your project a name.")
        return value


class ProjectDelete(BaseModel):
    model_config = {"extra": "forbid"}
    confirmation: str = Field(min_length=1, max_length=80)
