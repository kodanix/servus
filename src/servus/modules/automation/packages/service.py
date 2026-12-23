"""Resolve portable requirements into private local bindings without running a graph."""

import base64
import copy
import hashlib
import json
from pathlib import Path

from servus.core.config import Cancelled, UserError
from servus.core.identity import now, uid
from servus.modules.automation.packages.exporter import PortableExporter
from servus.modules.automation.packages.format import (
    decode_package,
    encode_bundle,
    safe_name,
    validate_package,
)
from servus.modules.automation.schemas import CONFIGS, Workflow
from servus.modules.chat.schemas import HubModel
from servus.modules.models.schemas import HubImport


def fingerprint(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


class WorkflowPackages:
    def __init__(self, automations, model_imports=None, *, extensions=None, providers=None):
        self.automations, self.store, self.jobs = automations, automations.store, automations.jobs
        self.model_imports, self.extensions, self.providers = model_imports, extensions, providers
        self.definition_installer = None
        self.root = automations.root / "packages"
        self.root.mkdir(exist_ok=True)

    def _persist(self, record):
        return self.store.persist("workflow_package", record, self.root / (record["id"] + ".json"))

    def preview_bytes(self, content, filename="workflow.json"):
        value, files = decode_package(content)
        if value.get("format") != "servus-workflow":
            try:
                legacy = Workflow.model_validate(value)
            except Exception as exc:
                raise UserError("Choose a Servus automation JSON or .servusflow bundle.") from exc
            return {"legacy": True, "workflow": legacy.model_dump(), "name": legacy.name}
        record = {
            "id": uid(),
            "created_at": now(),
            "package": value,
            "digest": fingerprint(value),
            "status": "needs_setup",
            "bindings": {},
            "children": {},
            "definition_ids": {},
            "definition_fingerprints": {},
            "files": {name: base64.b64encode(data).decode() for name, data in files.items()},
            "source_name": Path(filename).name[:200],
        }
        self._persist(record)
        return self.preview(record["id"])

    def _models(self, dependency):
        kind = "text_model" if dependency["kind"] == "text_model" else "model"
        values = self.store.list(kind)
        return [
            m
            for m in values
            if (dependency["kind"] != "lora" or m.get("kind") == "lora")
            and (dependency["kind"] != "image_model" or m.get("kind") == "model")
            and (not dependency.get("family") or m.get("family") == dependency["family"])
        ]

    @staticmethod
    def _matches(model, dependency):
        source = dependency["source"]
        if source["type"] == "binding":
            return True
        if (
            source["type"] != "huggingface"
            or model.get("repo") != source.get("repo")
            or model.get("revision") != source.get("revision")
        ):
            return False
        filename = source.get("filename")
        if filename:
            if dependency["kind"] == "text_model" and model.get("backend") == "llama.cpp":
                return model.get("filename") == filename
            return (
                model.get("signature") == f"{source['repo']}@{source['revision']}:{filename}:lora"
                if dependency["kind"] == "lora"
                else model.get("signature") == f"{source['repo']}@{source['revision']}:{filename}:model"
            )
        return model.get("format") != "single"

    def _selection(self, dependency, bindings):
        candidates = self._models(dependency)
        selected = bindings.get(dependency["id"])
        if selected:
            match = next((m for m in candidates if m["id"] == selected), None)
            if not match or not self._matches(match, dependency):
                raise UserError("A selected model does not match this automation's locked requirement.")
            return match
        if dependency["source"]["type"] == "huggingface":
            return next((m for m in candidates if self._matches(m, dependency)), None)
        return None

    def preview(self, package_id, bindings=None):
        record = self.store.get("workflow_package", package_id)
        job = self.jobs.outcome(record.get("job_id")) if record.get("job_id") else {}
        if record["status"] == "preparing" and record.get("job_id"):
            job = self.jobs.outcome(record["job_id"])
            if job["status"] not in {"queued", "running"}:
                # The worker saves its result before completing its job. Re-read it so a
                # poll that started during preparation cannot overwrite the ready record.
                with self.store.lock:
                    record = self.store.get("workflow_package", package_id)
                    if record["status"] == "preparing":
                        record.update(
                            status="needs_setup",
                            message=job.get("error")
                            or "Preparation stopped. Review bindings and prepare again to resume.",
                        )
                        self._persist(record)
        package = record["package"]
        bindings = record.get("bindings", {}) if bindings is None else bindings
        requirements = []
        for dep in package["dependencies"]:
            if dep["kind"] == "provider_model":
                selection = bindings.get(dep["id"])
                requirements.append(
                    {
                        **dep,
                        "state": "bound" if selection else "needs_binding",
                        "selected_id": selection,
                        "choices": self._provider_choices(dep),
                    }
                )
                continue
            try:
                selected = self._selection(dep, bindings)
            except UserError:
                selected = None
            requirements.append(
                {
                    **dep,
                    "state": "available"
                    if selected
                    else "download"
                    if dep["source"]["type"] == "huggingface"
                    else "needs_binding",
                    "selected_id": selected["id"] if selected else None,
                    "choices": [
                        {"id": m["id"], "name": m["name"]} for m in self._models(dep) if self._matches(m, dep)
                    ],
                }
            )
        resources = []
        for name, binding in package["bindings_required"].items():
            kind = {
                "project": "project",
                "workspace": "sandbox",
                "agent": "agent",
                "provider": "provider_connection",
            }[binding["type"]]
            options = [m for m in self.store.list(kind) if not m.get("archived")]
            resources.append(
                {
                    "id": name,
                    **binding,
                    "selected_id": bindings.get(name),
                    "choices": [
                        {"id": m["id"], "name": m.get("name", m.get("title", "Resource"))} for m in options
                    ],
                }
            )
        downloads = [r for r in requirements if r["state"] == "download"]
        return {
            "id": package_id,
            "name": package["workflow"]["name"],
            "digest": record["digest"],
            "status": record["status"],
            "job_id": record.get("job_id"),
            "workflow_id": record.get("workflow_id"),
            "message": record.get("message", "Choose the resources this automation will use."),
            "progress": job.get("progress", 0),
            "progress_message": job.get("message", ""),
            "requirements": requirements,
            "bindings": resources,
            "definitions": package["definitions"],
            "files": [
                {"name": f["name"], "bytes": f["bytes"]} for f in package.get("lock", {}).get("files", [])
            ],
            "download_bytes": sum(r["size_bytes"] for r in downloads if r.get("size_bytes") is not None),
            "unknown_download_sizes": sum(r.get("size_bytes") is None for r in downloads),
            "resolution": package["resolution"],
            "local_only": not any(d["kind"] == "provider_model" for d in package["dependencies"]),
        }

    def _provider_choices(self, dependency):
        if not self.providers:
            return []
        records = self.providers.list() if hasattr(self.providers, "list") else []
        return [
            {"id": item["id"], "name": item.get("name", "Provider")}
            for item in records
            if item.get("enabled")
        ]

    def _materialize(self, package, bindings):
        graph = copy.deepcopy(package["workflow"])
        deps = {d["id"]: d for d in package["dependencies"]}
        for node in graph["nodes"]:
            config = node["config"]
            for key, target in (
                ("model_ref", "model_id"),
                ("lora_ref", "lora_id"),
                ("project_ref", "project_id"),
                ("workspace_ref", "workspace_id"),
                ("agent_ref", "agent_id"),
            ):
                if key not in config:
                    continue
                name = config.pop(key)
                if not isinstance(name, str) or name not in bindings:
                    raise UserError("Choose a local resource for every required automation reference.")
                if key == "model_ref" and deps.get(name, {}).get("kind") == "provider_model":
                    remote_id = deps[name]["source"].get("remote_model_id")
                    if not remote_id:
                        raise UserError("The provider requirement has no model identifier.")
                    config["model_ref"] = {
                        "kind": "provider",
                        "connection_id": bindings[name],
                        "remote_model_id": remote_id,
                    }
                else:
                    config[target] = bindings[name]
            if "model_refs" in config:
                refs = config.pop("model_refs")
                if not isinstance(refs, list) or any(ref not in bindings for ref in refs):
                    raise UserError("Bind all model-library requirements first.")
                config["ids"] = [bindings[ref] for ref in refs]
        try:
            return Workflow.model_validate(graph)
        except Exception as exc:
            raise UserError(
                "This automation uses a step or setting unsupported by this Servus version."
            ) from exc

    def prepare(self, package_id, options):
        with self.jobs.lock, self.store.lock:
            record = self.store.get("workflow_package", package_id)
            if record.get("job_id"):
                job = self.jobs.outcome(record["job_id"])
                if job["status"] in {"queued", "running"}:
                    raise UserError("This automation is already being prepared.")
            allowed = set(record["package"]["bindings_required"]) | {
                d["id"] for d in record["package"]["dependencies"]
            }
            if set(options.bindings) - allowed:
                raise UserError("A binding is not declared by this automation.")
            combined = {k: v for k, v in {**record["bindings"], **options.bindings}.items() if v}
            for dep in record["package"]["dependencies"]:
                if dep["kind"] != "provider_model":
                    self._selection(dep, combined)
                elif combined.get(dep["id"]):
                    self._validate_provider(dep, combined[dep["id"]])
            record.update(
                bindings=combined,
                status="preparing",
                message="Preparing automation dependencies",
            )
            self._persist(record)
            try:
                job = self.jobs.submit(
                    "workflow-prepare",
                    "Preparing " + record["package"]["workflow"]["name"],
                    lambda context: self._prepare(package_id, options.download_missing, context),
                    lane="preparation",
                    payload={
                        "package_id": package_id,
                        "digest": record["digest"],
                        "download_missing": options.download_missing,
                    },
                )
            except Exception:
                record.update(status="needs_setup", message="Preparation could not start. Try again.")
                self._persist(record)
                raise
            record["job_id"] = job["id"]
            self._persist(record)
            return self.preview(package_id)

    def _prepare(self, package_id, download_missing, context):
        record = self.store.get("workflow_package", package_id)
        package = validate_package(record["package"])
        bindings = dict(record["bindings"])
        try:
            for index, dep in enumerate(package["dependencies"]):
                context.check()
                context.update(index * 80 / max(len(package["dependencies"]), 1), "Preparing " + dep["name"])
                if dep["kind"] == "provider_model":
                    if dep["id"] not in bindings:
                        continue
                    self._validate_provider(dep, bindings[dep["id"]])
                    continue
                model = self._selection(dep, bindings)
                if not model and download_missing and dep["source"]["type"] == "huggingface":
                    if not self.model_imports:
                        raise UserError("Model downloads are unavailable in this workspace.")
                    child_id = record.get("children", {}).get(dep["id"])
                    previous = self.jobs.outcome(child_id) if child_id else None
                    if previous and previous["status"] in {"queued", "running"}:
                        child = {"id": child_id}
                    else:
                        source = dep["source"]
                        link = f"https://huggingface.co/{source['repo']}/tree/{source['revision']}"
                        request = (
                            HubModel(source=link, filename=source.get("filename"))
                            if dep["kind"] == "text_model"
                            else HubImport(
                                source=link,
                                filename=source.get("filename"),
                                kind="lora" if dep["kind"] == "lora" else "model",
                                family=dep.get("family") or "auto",
                            )
                        )
                        with self.jobs.child_scope(context.record["id"]):
                            child = self.model_imports.start(
                                request, kind="text" if dep["kind"] == "text_model" else "image"
                            )
                        record["children"][dep["id"]] = child["id"]
                        self._persist(record)
                    try:
                        model = self.automations.wait_child(child["id"], context)
                    except Cancelled:
                        self.jobs.cancel(child["id"])
                        raise
                    if not self._matches(model, dep):
                        raise UserError("The downloaded model does not match the locked source.")
                if model:
                    self._verify_files(model, dep, context)
                    bindings[dep["id"]] = model["id"]
                    record["bindings"] = bindings
                    self._persist(record)
            for key, requirement in package["bindings_required"].items():
                if key in bindings:
                    kind = {
                        "project": "project",
                        "workspace": "sandbox",
                        "agent": "agent",
                        "provider": "provider_connection",
                    }[requirement["type"]]
                    resource = self.store.get(kind, bindings[key])
                    if resource.get("archived"):
                        raise UserError("Restore the selected resource before using it.")
            # Skills are registered first so agent references always resolve to local definitions.
            for definition in sorted(package["definitions"], key=lambda d: d["kind"] == "agent"):
                if definition["id"] in record["definition_ids"]:
                    bindings[definition["id"]] = record["definition_ids"][definition["id"]]
                    continue
                resolved = self._resolve_definition(definition, package, bindings)
                if resolved is None:
                    continue
                if definition["kind"] == "agent" and self.definition_installer is None:
                    continue
                if self.definition_installer and definition["kind"] in {"agent", "skill"}:
                    saved = self.definition_installer(definition["kind"], resolved)
                else:
                    saved = self.store.put(
                        "package_definition",
                        {
                            **definition,
                            "id": uid(),
                            "source_id": definition["id"],
                            "package_id": package_id,
                            "enabled": False,
                        },
                    )
                record["definition_ids"][definition["id"]] = saved["id"]
                record.setdefault("definition_fingerprints", {})[definition["id"]] = (
                    self._definition_fingerprint(saved)
                )
                bindings[definition["id"]] = saved["id"]
                record["bindings"] = bindings
                self._persist(record)
            missing = (set(package["bindings_required"]) | {d["id"] for d in package["dependencies"]}) - set(
                bindings
            )
            missing.update(
                d["id"] for d in package["definitions"] if d["kind"] == "agent" and d["id"] not in bindings
            )
            if missing:
                record.update(
                    status="needs_setup",
                    message="Imported. Choose missing resources or prepare downloads before running.",
                )
                self._persist(record)
                return {"package_id": package_id, "needs_setup": sorted(missing)}
            workflow = self._materialize(package, bindings)
            if package["resolution"] == "unlocked":
                package.update(
                    resolution="locked",
                    lock={"version": 1, "dependencies": copy.deepcopy(package["dependencies"]), "files": []},
                )
                record.update(source_digest=record["digest"], package=package, digest=fingerprint(package))
            saved = self.automations.save(workflow, record.get("workflow_id"))
            saved.update(package_id=package_id, package_digest=record["digest"])
            self.store.persist("workflow", saved, self.automations.root / "workflows" / f"{saved['id']}.json")
            record.update(
                status="ready",
                workflow_id=saved["id"],
                message="Automation imported. Review its settings, then run when ready.",
            )
            self._persist(record)
            return {"package_id": package_id, "workflow_id": saved["id"]}
        except (UserError, Cancelled) as exc:
            record.update(
                status="needs_setup",
                message="Preparation stopped. Downloaded models are kept."
                if isinstance(exc, Cancelled)
                else str(exc),
            )
            self._persist(record)
            raise

    def _validate_provider(self, dependency, connection_id):
        if connection_id not in {c["id"] for c in self._provider_choices(dependency)}:
            raise UserError("Choose an enabled API connection for this model requirement.")
        router = self.automations.text_engine
        if not hasattr(router, "resolve"):
            raise UserError("API model routing is unavailable.")
        router.resolve(
            model_ref={
                "kind": "provider",
                "connection_id": connection_id,
                "remote_model_id": dependency["source"]["remote_model_id"],
            }
        )

    def validate_workflow(self, workflow, context=None):
        if not workflow.get("package_id"):
            return
        record = self.store.get("workflow_package", workflow["package_id"])
        if record["status"] != "ready" or record["digest"] != workflow.get("package_digest"):
            raise UserError("Finish this automation's package setup before running it.")
        for dep in record["package"]["dependencies"]:
            if dep["kind"] == "provider_model":
                self._validate_provider(dep, record["bindings"].get(dep["id"]))
            else:
                model = self._selection(dep, record["bindings"])
                if not model:
                    raise UserError("A locked model is no longer available. Resume this automation's setup.")
                if context:
                    self._verify_files(model, dep, context)

    def source(self, package_id):
        record = self.store.get("workflow_package", package_id)
        return encode_bundle(
            record["package"], {name: base64.b64decode(value) for name, value in record["files"].items()}
        )

    def _resolve_definition(self, definition, package, bindings):
        resolved = copy.deepcopy(definition)
        if definition["kind"] != "agent":
            return resolved
        content = resolved["content"]
        refs = [content[key] for key in ("model_ref", "workspace_ref") if content.get(key)] + content.get(
            "skill_refs", []
        )
        if any(not isinstance(ref, str) or ref not in bindings for ref in refs):
            return None
        content["skill_ids"] = [bindings[ref] for ref in content.pop("skill_refs", [])]
        if "workspace_ref" in content:
            content["workspace_id"] = bindings[content.pop("workspace_ref")]
        if "model_ref" in content:
            ref = content.pop("model_ref")
            dependency = next((d for d in package["dependencies"] if d["id"] == ref), None)
            if dependency and dependency["kind"] == "provider_model":
                content["model_ref"] = {
                    "kind": "provider",
                    "connection_id": bindings[ref],
                    "remote_model_id": dependency["source"]["remote_model_id"],
                }
            else:
                content["model_id"] = bindings[ref]
        return resolved

    @staticmethod
    def _verify_files(model, dependency, context):
        root = Path(model["path"])
        if not root.exists():
            raise UserError("A required model's files are missing. Restore or reimport it before continuing.")
        if not root.is_dir() and len(dependency["files"]) > 1:
            raise UserError("A single weight file cannot satisfy a multi-file inventory.")
        for expected in dependency["files"]:
            context.check()
            path = root / safe_name(expected["name"]) if root.is_dir() else root
            if (
                path.resolve() != path.absolute()
                or not path.is_file()
                or path.is_symlink()
                or path.stat().st_size != expected["bytes"]
            ):
                raise UserError("A model file is missing or does not match the package inventory.")
            checksum = hashlib.sha256()
            with path.open("rb") as file:
                while chunk := file.read(4 * 1024 * 1024):
                    context.check()
                    checksum.update(chunk)
            if checksum.hexdigest() != expected["sha256"]:
                raise UserError("A model file failed its locked integrity check.")

    def list(self):
        return [
            self.preview(r["id"])
            for r in sorted(self.store.list("workflow_package"), key=lambda r: r["created_at"], reverse=True)[
                :30
            ]
        ]

    def export(self, workflow, *, bundle=False, workflow_id=None):
        graph = Workflow.model_validate(workflow).model_dump()
        source_metadata = {}
        original = None
        if workflow_id:
            previous = self.store.get("workflow", workflow_id)
            if previous.get("package_id"):
                original = self.store.get("workflow_package", previous["package_id"])
            if (
                original
                and self._definitions_unchanged(original)
                and self._canonical_graph(
                    self._materialize(original["package"], original["bindings"]).model_dump()
                )
                == self._canonical_graph(graph)
            ):
                package = validate_package(original["package"])
                files = {name: base64.b64decode(value) for name, value in original.get("files", {}).items()}
                if files and not bundle:
                    raise UserError("This automation includes files. Choose Automation bundle to preserve them.")
                return encode_bundle(package, files) if bundle else json.dumps(package, indent=2).encode()
            if original:
                source_metadata = original["package"].get("metadata", {})
                if original.get("files") or any(
                    d["kind"] in {"mcp", "environment"} for d in original["package"]["definitions"]
                ):
                    raise UserError(
                        "This edited automation includes imported files or environment definitions. Export its unchanged source package from Import an automation, or duplicate the graph to share a new recipe."
                    )
        package = PortableExporter(self.store, self.automations.text_engine).package(graph)
        if original:
            for dependency in package["dependencies"]:
                exact = next(
                    (
                        d
                        for d in original["package"]["dependencies"]
                        if d["kind"] == dependency["kind"]
                        and d["source"] == dependency["source"]
                        and d["source"]["type"] == "huggingface"
                    ),
                    None,
                )
                if exact:
                    dependency["files"] = copy.deepcopy(exact["files"])
            package["lock"]["dependencies"] = copy.deepcopy(package["dependencies"])
        package["metadata"] = source_metadata
        value = validate_package(package)
        return encode_bundle(value, {}) if bundle else json.dumps(value, indent=2).encode()

    @staticmethod
    def _canonical_graph(graph):
        value = copy.deepcopy(graph)
        for node in value["nodes"]:
            node["config"] = CONFIGS[node["kind"]].model_validate(node["config"]).model_dump()
        return value

    @staticmethod
    def _definition_fingerprint(record):
        return fingerprint(
            {
                k: v
                for k, v in record.items()
                if k not in {"enabled", "updated_at", "created_at", "path", "folder"}
            }
        )

    def _definitions_unchanged(self, record):
        for definition in record["package"]["definitions"]:
            identity = record.get("definition_ids", {}).get(definition["id"])
            expected = record.get("definition_fingerprints", {}).get(definition["id"])
            if not identity or not expected:
                return False
            kind = definition["kind"] if definition["kind"] in {"agent", "skill"} else "package_definition"
            try:
                current = self.store.get(kind, identity)
            except UserError:
                return False
            if self._definition_fingerprint(current) != expected:
                return False
        return True
