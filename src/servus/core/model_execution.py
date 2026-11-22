"""Portable model selection at the application boundary."""

import hashlib
import json
from typing import Annotated, Literal
from urllib.parse import quote, unquote

from pydantic import BaseModel, ConfigDict, Field

from servus.core.config import UserError

MAX_MODEL_CONTEXT = 2_000_000


class ContextOptions(BaseModel):
    context_mode: Literal["auto", "manual"] = "auto"
    context_preference: Literal["balanced", "speed"] = "balanced"
    context_target: int = Field(default=65536, ge=1024, le=MAX_MODEL_CONTEXT)
    context_limit: int | None = Field(default=None, ge=1024, le=MAX_MODEL_CONTEXT)
    auto_compact: bool = True
    memory_reserve_mb: int = Field(default=1024, ge=256, le=65536)


class ContextPatch(BaseModel):
    context_mode: Literal["auto", "manual"] | None = None
    context_preference: Literal["balanced", "speed"] | None = None
    context_target: int | None = Field(default=None, ge=1024, le=MAX_MODEL_CONTEXT)
    context_window: int | None = Field(default=None, ge=1024, le=MAX_MODEL_CONTEXT)
    context_limit: int | None = Field(default=None, ge=1024, le=MAX_MODEL_CONTEXT)
    auto_compact: bool | None = None
    memory_reserve_mb: int | None = Field(default=None, ge=256, le=65536)


def allocation_options(options):
    values = ContextOptions.model_validate(options).model_dump(exclude={"auto_compact"})
    values["context_window"] = (
        options.get("context_window", 4096) if values["context_mode"] == "manual" else None
    )
    return values


def residency_key(model, options, resource_level="moderate"):
    """Weight/config identity, excluding sampling, history and chat ownership."""
    value = {
        "resource_level": resource_level,
        "id": model["id"],
        "path": model.get("path"),
        "backend": model.get("backend"),
        "runtime": model.get("runtime_config"),
        "allocation": allocation_options(options) if options else None,
    }
    return hashlib.sha256(json.dumps(value, sort_keys=True).encode()).hexdigest()


class GgufSettings(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    context_window: int = Field(default=8192, ge=1024, le=MAX_MODEL_CONTEXT)
    gpu_layers: int = Field(
        default=-1, ge=-1, le=1000, description="-1 automatically fits GPU memory; 0 uses CPU."
    )
    threads: int = Field(default=0, ge=0, le=256, description="0 uses the runtime default.")


class LocalModelRef(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["local"] = "local"
    model_id: str = Field(min_length=1, max_length=200)


class ProviderModelRef(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["provider"] = "provider"
    connection_id: str = Field(pattern=r"^[a-f0-9]{32}$")
    remote_model_id: str = Field(min_length=1, max_length=200, pattern=r"^[^\s\x00-\x1f]+$")


ModelRef = Annotated[LocalModelRef | ProviderModelRef, Field(discriminator="kind")]


def provider_model_id(connection_id, remote_model_id):
    return "provider:" + connection_id + ":" + quote(remote_model_id, safe="")


def model_reference(model_id=None, model_ref=None):
    if model_ref:
        value = model_ref.model_dump() if isinstance(model_ref, BaseModel) else model_ref
        ref = (
            ProviderModelRef.model_validate(value)
            if value.get("kind") == "provider"
            else LocalModelRef.model_validate(value)
        )
        expected = (
            provider_model_id(ref.connection_id, ref.remote_model_id)
            if ref.kind == "provider"
            else ref.model_id
        )
        if model_id and model_id != expected:
            raise UserError("The selected model and model reference do not match.")
        return ref.model_dump()
    if model_id and model_id.startswith("provider:"):
        try:
            _, connection_id, remote_id = model_id.split(":", 2)
            return ProviderModelRef(
                connection_id=connection_id, remote_model_id=unquote(remote_id)
            ).model_dump()
        except ValueError as exc:
            raise UserError("Choose the API model again.") from exc
    if model_id:
        return LocalModelRef(model_id=model_id).model_dump()
    raise UserError("Choose a local model or an API model first.")
