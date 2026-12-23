from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from servus.core.model_execution import ContextPatch
from servus.core.project_templates import ProjectTemplateID
from servus.modules.automation.schemas import Kind, Workflow
from servus.modules.images.schemas import DraftRequest, GenerateRequest
from servus.modules.training.schemas import TrainingCreate


class Args(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    request_id: str | None = Field(
        default=None, max_length=100, description="Optional retry key for mutations."
    )


class Empty(Args):
    pass


class AutomationBlocks(Args):
    kind: Kind | None = None


class ModelList(Args):
    type: Literal["all", "image", "text"] = "all"


MODEL_TYPE = Field(
    default="auto",
    description='"text" for chat and coding models, "image" for picture models. "auto" works it out.',
)


class ModelSearch(Args):
    query: str = Field(min_length=1, max_length=120, description="One to three keywords, not a sentence.")
    type: Literal["auto", "image", "text"] = MODEL_TYPE


class ModelInspect(Args):
    source: str = Field(
        min_length=3, max_length=500, description="Repository id such as owner/name, or its link."
    )
    type: Literal["auto", "image", "text"] = MODEL_TYPE
    filename: str | None = Field(
        default=None,
        max_length=500,
        description="For GGUF, choose a quantization filename returned by inspect_model.",
    )


class ModelImport(ModelInspect):
    filename: str | None = Field(default=None, max_length=500)
    kind: Literal["model", "lora"] = "model"
    family: Literal["auto", "sd", "sdxl", "flux"] = "auto"


class LocalImport(Args):
    path: str = Field(min_length=1, max_length=1000)
    type: Literal["image", "text"] = "image"
    kind: Literal["model", "lora"] = "model"
    family: Literal["auto", "sd", "sdxl", "flux"] = "auto"


class ModelID(Args):
    model_id: str = Field(min_length=1, max_length=100)


class Organize(ModelID):
    labels: list[str] = Field(default_factory=list, max_length=24)
    collections: list[str] = Field(default_factory=list, max_length=24)


class ProjectList(Args):
    include_archived: bool = True


class ProjectID(Args):
    project_id: str = Field(min_length=1, max_length=100)


class ProjectCreate(Args):
    name: str = Field(min_length=1, max_length=80)
    template_id: ProjectTemplateID = "text-to-image"
    brief: str = Field(default="", max_length=2000)


class ProjectUpdate(ProjectID):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    archived: bool | None = None


class DraftSettings(DraftRequest):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class ImageSettings(GenerateRequest):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class TrainingSettings(TrainingCreate):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class ConfigureProject(ProjectID):
    settings: DraftSettings


class Generate(ProjectID):
    settings: ImageSettings


class OutputID(Args):
    output_id: str = Field(min_length=1, max_length=100)
    favorite: bool = True


class WorkflowID(Args):
    workflow_id: str = Field(min_length=1, max_length=100)


class SaveWorkflow(Args):
    workflow: Workflow
    workflow_id: str | None = Field(default=None, max_length=100)


class ImageWorkflow(ProjectID):
    name: str = Field(min_length=1, max_length=80)
    model_id: str = Field(min_length=1, max_length=100)
    prompts: list[str] = Field(min_length=1, max_length=20)
    negative_prompt: str = Field(default="", max_length=8000)
    aspect: Literal["square", "portrait", "landscape"] = "square"
    quality: Literal["quick", "balanced", "best"] = "best"
    count: int = Field(default=1, ge=1, le=4)
    seed: int | None = Field(default=None, ge=0, le=2**32 - 1)
    lora_id: str | None = None
    lora_strength: float = Field(default=0.8, ge=0, le=2)
    favorite: bool = False


class JobID(Args):
    job_id: str = Field(min_length=1, max_length=100)


class DatasetImport(ProjectID):
    name: str = Field(min_length=1, max_length=80)
    path: str = Field(min_length=1, max_length=1000)


class Captions(Args):
    dataset_id: str = Field(min_length=1, max_length=100)
    captions: dict[str, str]


class Train(Args):
    settings: TrainingSettings


class RunID(Args):
    run_id: str = Field(min_length=1, max_length=100)


class ChatConfig(Args, ContextPatch):
    temperature: float | None = Field(default=None, ge=0, le=1.5)
    max_tokens: int | None = Field(default=None, ge=32, le=131072)
    model_id: str | None = None


class MCPUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: bool


class Decision(BaseModel):
    model_config = ConfigDict(extra="forbid")
    confirmation: str = Field(min_length=1, max_length=80)


class ExtensionCall(Args):
    connection_id: str = Field(min_length=1, max_length=100)
    tool: str = Field(min_length=1, max_length=200)
    arguments: dict = Field(default_factory=dict)


class MemoryText(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str = Field(min_length=2, max_length=300)
