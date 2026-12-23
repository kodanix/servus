"""Bounded, side-effect-free package decoding. No extraction and no import hooks."""

import hashlib
import io
import json
import re
import stat
import zipfile
from pathlib import PurePosixPath

from pydantic import ValidationError

from servus.core.config import UserError
from servus.modules.automation.packages.schemas import Package

MAX_UPLOAD = 16 * 1024 * 1024
MAX_JSON = 2 * 1024 * 1024
MAX_FILE = 4 * 1024 * 1024
MAX_EXPANDED = 32 * 1024 * 1024
RESERVED = {
    "CON",
    "PRN",
    "AUX",
    "NUL",
    *(f"COM{i}" for i in range(1, 10)),
    *(f"LPT{i}" for i in range(1, 10)),
}
FORBIDDEN_KEYS = {
    "api_key",
    "token",
    "password",
    "credential",
    "credential_ref",
    "secret",
    "authorization",
    "enabled",
    "grants",
    "host_path",
    "cwd",
    "model_id",
    "model_ids",
    "skill_ids",
    "workspace_id",
    "connection_id",
}


def safe_name(name):
    if not isinstance(name, str) or not name or len(name) > 300 or "\\" in name or ":" in name:
        raise UserError("The package contains an unsupported file path.")
    path = PurePosixPath(name)
    if path.is_absolute() or any(p in {".", "..", ""} for p in name.split("/")):
        raise UserError("The package contains an unsafe file path.")
    if any(
        p.endswith((".", " ")) or p.split(".")[0].upper() in RESERVED or any(ord(c) < 32 for c in p)
        for p in path.parts
    ):
        raise UserError("The package contains a filename this workspace cannot safely use.")
    return name


def _pairs(pairs):
    value = {}
    for key, item in pairs:
        if key in value:
            raise ValueError("duplicate JSON field")
        value[key] = item
    return value


def _json(data):
    if len(data) > MAX_JSON:
        raise UserError("Automation JSON must be smaller than 2 MiB.")
    try:
        value = json.loads(
            data, object_pairs_hook=_pairs, parse_constant=lambda _: (_ for _ in ()).throw(ValueError())
        )
        _bounded(value)
        return value
    except (ValueError, UnicodeError, RecursionError) as exc:
        raise UserError("Choose a valid automation JSON file with unique field names.") from exc


def _bounded(value, depth=0):
    if depth > 24:
        raise ValueError("JSON nesting is too deep")
    if isinstance(value, dict):
        if len(value) > 2000:
            raise ValueError("Too many fields")
        for item in value.values():
            _bounded(item, depth + 1)
    elif isinstance(value, list):
        if len(value) > 2000:
            raise ValueError("Too many entries")
        for item in value:
            _bounded(item, depth + 1)


def _definition_safety(value):
    if isinstance(value, dict):
        for key, item in value.items():
            if key.casefold() in FORBIDDEN_KEYS:
                raise UserError(
                    "Shared definitions cannot include credentials, host execution paths or permission grants."
                )
            _definition_safety(item)
    elif isinstance(value, list):
        for item in value:
            _definition_safety(item)


def validate_package(value):
    try:
        _bounded(value)
        package = Package.model_validate(value).model_dump(mode="json", exclude_none=True)
    except (ValidationError, ValueError, RecursionError) as exc:
        raise UserError("This automation package has an unsupported version or invalid fields.") from exc
    dependencies = package["dependencies"]
    if any(not re.fullmatch(r"[a-zA-Z][a-zA-Z0-9_-]*\.[a-zA-Z0-9_.-]+", key) for key in package["metadata"]):
        raise UserError("Optional metadata keys must be namespaced, such as example.notes.")
    _definition_safety(package["metadata"])
    if len({d["id"] for d in dependencies}) != len(dependencies):
        raise UserError("Dependency names must be unique.")
    for key in package["bindings_required"]:
        if not re.fullmatch(r"[a-zA-Z0-9_-]{1,64}", key):
            raise UserError("A resource binding has an invalid name.")
    for item in dependencies:
        source = item["source"]
        if (item["kind"] == "provider_model") != (source["type"] == "provider"):
            raise UserError(
                "An API model must use a provider requirement, separate from local model sources."
            )
        if source["type"] == "provider" and not source.get("remote_model_id"):
            raise UserError("An API requirement needs its remote model name.")
        if source["type"] == "huggingface" and (not source.get("repo") or not source.get("revision")):
            raise UserError("Model downloads require a repository and full immutable commit revision.")
        if source.get("filename"):
            safe_name(source["filename"])
            if not source["filename"].endswith(".safetensors") and not (
                item["kind"] == "text_model" and source["filename"].endswith(".gguf")
            ):
                raise UserError("Model weight references must use safetensors, or GGUF for text models.")
        if item["kind"] == "lora" and source["type"] == "huggingface" and not source.get("filename"):
            raise UserError("A LoRA download needs its exact safetensors filename.")
        for file in item["files"]:
            safe_name(file["name"])
    if package["resolution"] == "locked":
        if "lock" not in package or package["lock"]["dependencies"] != dependencies:
            raise UserError("The immutable dependency lock does not match the automation requirements.")
    elif "lock" in package:
        raise UserError("An unlocked recipe cannot claim a resolved lock.")
    files = package.get("lock", {}).get("files", [])
    names = set()
    for item in files:
        name = safe_name(item["name"])
        if not name.startswith("files/") or name.casefold() in names:
            raise UserError("Bundled files need unique names under files/.")
        names.add(name.casefold())
    if len({d["id"] for d in package["definitions"]}) != len(package["definitions"]):
        raise UserError("Shared definition names must be unique.")
    logical_ids = (
        [d["id"] for d in dependencies]
        + list(package["bindings_required"])
        + [d["id"] for d in package["definitions"]]
    )
    if len(set(logical_ids)) != len(logical_ids):
        raise UserError("Dependency, resource and definition references must be distinct.")
    for definition in package["definitions"]:
        _definition_safety(definition["content"])
        content = definition["content"]
        if definition["kind"] == "agent":
            allowed = {
                "name",
                "description",
                "instructions",
                "model_ref",
                "skill_refs",
                "workspace_ref",
                "tools",
                "max_steps",
                "max_seconds",
                "context_mode",
                "context_preference",
                "context_target",
                "context_window",
                "context_limit",
                "memory_reserve_mb",
                "auto_compact",
            }
            if not isinstance(content, dict) or set(content) - allowed:
                raise UserError(
                    "An agent definition has unsupported settings. Use logical model, skill and workspace references."
                )
            refs = [content[key] for key in ("model_ref", "workspace_ref") if key in content]
            skills = content.get("skill_refs", [])
            if not isinstance(skills, list) or any(
                not isinstance(ref, str) or ref not in logical_ids for ref in [*refs, *skills]
            ):
                raise UserError("An agent refers to an undeclared model, workspace or skill.")
        if definition["kind"] == "mcp" and isinstance(content, dict):
            if set(content) - {
                "name",
                "description",
                "transport",
                "command",
                "args",
                "workspace_ref",
                "required_tools",
            }:
                raise UserError(
                    "Shared MCP definitions describe requirements; configure endpoints and credentials locally."
                )
    workflow = package["workflow"]
    if set(workflow) - {"name", "nodes", "edges", "schema_version", "dedicated_environment"}:
        raise UserError("A portable graph cannot include local run metadata.")
    if workflow.get("schema_version", 1) not in {1, 2}:
        raise UserError("This graph version needs a newer Servus release.")
    if not isinstance(workflow.get("nodes"), list) or not 1 <= len(workflow["nodes"]) <= 20:
        raise UserError("An automation needs 1–20 steps.")
    if not isinstance(workflow.get("edges"), list) or len(workflow["edges"]) > 40:
        raise UserError("An automation supports at most 40 arrows.")
    for node in workflow["nodes"]:
        if not isinstance(node, dict):
            raise UserError("An automation step must be an object.")
        config = node.get("config", {})
        if not isinstance(config, dict):
            raise UserError("A step has invalid settings.")
        if any(
            key in config for key in ("model_id", "project_id", "lora_id", "workspace_id", "agent_id", "ids")
        ):
            raise UserError("Portable steps must use resource references rather than local IDs.")
        _definition_safety(config)
        for key in ("model_ref", "lora_ref", "project_ref", "workspace_ref", "agent_ref"):
            if key in config and (not isinstance(config[key], str) or config[key] not in logical_ids):
                raise UserError("An automation step refers to an undeclared resource.")
        if "model_refs" in config and (
            not isinstance(config["model_refs"], list)
            or any(not isinstance(ref, str) or ref not in logical_ids for ref in config["model_refs"])
        ):
            raise UserError("A model-library step refers to an undeclared model.")
    return package


def decode_package(data):
    if len(data) > MAX_UPLOAD:
        raise UserError("Choose an automation file smaller than 16 MiB. Weight bundles are not supported yet.")
    if not data.startswith(b"PK"):
        value = _json(data)
        if isinstance(value, dict) and value.get("format") != "servus-workflow":
            return value, {}  # Legacy JSON is separately validated by Workflow.
        package = validate_package(value)
        if package.get("lock", {}).get("files"):
            raise UserError("This automation includes files. Import its .servusflow bundle instead.")
        return package, {}
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            infos = archive.infolist()
            if len(infos) > 302:
                raise UserError("This bundle contains too many files.")
            names, total, files = set(), 0, {}
            for info in infos:
                name = safe_name(info.filename)
                mode = info.external_attr >> 16
                if name.casefold() in names or info.is_dir() or info.flag_bits & 1:
                    raise UserError("Duplicate, encrypted or directory entries are not supported.")
                if stat.S_IFMT(mode) not in {0, stat.S_IFREG}:
                    raise UserError("Links and special archive entries are not supported.")
                if name != "manifest.json" and name != "workflow.lock.json" and not name.startswith("files/"):
                    raise UserError("The bundle contains an undeclared entry.")
                if name.lower().endswith((".zip", ".servusflow", ".tar", ".gz", ".7z")):
                    raise UserError("Nested archives are not supported.")
                limit = MAX_JSON if name in {"manifest.json", "workflow.lock.json"} else MAX_FILE
                if info.file_size > limit or info.file_size > max(info.compress_size, 1) * 200:
                    raise UserError("An archive entry exceeds the expansion limits.")
                with archive.open(info) as stream:
                    value = stream.read(limit + 1)
                total += len(value)
                if len(value) > limit or total > MAX_EXPANDED:
                    raise UserError("The expanded bundle is too large.")
                files[name] = value
                names.add(name.casefold())
    except (zipfile.BadZipFile, RuntimeError, OSError, EOFError) as exc:
        raise UserError("The automation bundle is damaged or unsupported.") from exc
    if "manifest.json" not in files:
        raise UserError("This bundle has no manifest.json.")
    package = validate_package(_json(files.pop("manifest.json")))
    if "workflow.lock.json" in files and _json(files.pop("workflow.lock.json")) != package.get("lock"):
        raise UserError("The bundle and manifest dependency locks disagree.")
    expected = {f["name"]: f for f in package.get("lock", {}).get("files", [])}
    if set(files) != set(expected):
        raise UserError("The bundle file inventory does not match its lock.")
    for name, value in files.items():
        if (
            len(value) != expected[name]["bytes"]
            or hashlib.sha256(value).hexdigest() != expected[name]["sha256"]
        ):
            raise UserError("A bundled file failed its integrity check.")
    return package, files


def encode_bundle(value, files):
    package = validate_package(value)
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w", zipfile.ZIP_DEFLATED, allowZip64=True) as archive:
        archive.writestr("manifest.json", json.dumps(package, indent=2))
        if package.get("lock"):
            archive.writestr("workflow.lock.json", json.dumps(package["lock"], indent=2))
        for name, content in sorted(files.items()):
            archive.writestr(safe_name(name), content)
    encoded = stream.getvalue()
    decode_package(encoded)  # Apply the same limits and integrity rules to our own exports.
    return encoded
