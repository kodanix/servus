"""Pure image-model compatibility rules used at submission and execution."""

from collections.abc import Mapping
from typing import Any

from servus.core.config import UserError
from servus.modules.projects.policies import require_active


def validate_generation(project: Mapping[str, Any], model: Mapping[str, Any], lora: Mapping[str, Any] | None):
    require_active(project)
    if model["kind"] != "model":
        raise UserError("Choose a base image model.")
    if lora:
        if lora["kind"] != "lora" or lora["family"] != model["family"]:
            raise UserError("Choose a LoRA matching this base model family.")
        if lora.get("base_model_id") and lora["base_model_id"] != model["id"]:
            raise UserError("Use this trained LoRA with the base model it was trained on.")
