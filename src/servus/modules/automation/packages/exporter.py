"""Allowlisted serializers for sharing definitions without installation identities."""

import copy
import re

from servus.core.config import UserError


class PortableExporter:
    def __init__(self, store, router=None):
        self.store, self.router = store, router
        self.dependencies, self.bindings, self.definitions, self.seen = [], {}, [], {}

    def resource(self, kind, identity):
        key = kind + ":" + identity
        if key not in self.seen:
            self.seen[key] = kind + "-" + str(len(self.bindings) + 1)
            self.bindings[self.seen[key]] = {"type": kind, "name": "Choose a " + kind}
        return self.seen[key]

    def provider(self, value):
        # A private connection is a local binding, never part of the source identity.
        key = "provider:" + value["connection_id"] + ":" + value["remote_model_id"]
        if key not in self.seen:
            ref = "provider-" + str(len(self.dependencies) + 1)
            self.seen[key] = ref
            self.dependencies.append(
                {
                    "id": ref,
                    "kind": "provider_model",
                    "name": value["remote_model_id"],
                    "source": {"type": "provider", "remote_model_id": value["remote_model_id"]},
                    "files": [],
                }
            )
        return self.seen[key]

    def model(self, identity, kind):
        key = kind + ":" + identity
        if key in self.seen:
            return self.seen[key]
        if kind == "text_model" and identity.startswith("provider:"):
            if not self.router or not hasattr(self.router, "resolve"):
                raise UserError("Reconnect this API model before exporting it.")
            return self.provider(self.router.resolve(identity).get("model_ref"))
        model = self.store.get("text_model" if kind == "text_model" else "model", identity)
        ref = "model-" + str(len(self.dependencies) + 1)
        source = {"type": "binding"}
        if model.get("repo") and re.fullmatch(r"[0-9a-f]{40,64}", model.get("revision") or ""):
            source = {"type": "huggingface", "repo": model["repo"], "revision": model["revision"]}
            if model.get("backend") == "llama.cpp":
                source = (
                    {**source, "filename": model["filename"]}
                    if model.get("filename")
                    else {"type": "binding"}
                )
            if model.get("format") == "single":
                signature = model.get("signature", "").split(":")
                if len(signature) == 3 and signature[1] != "pipeline":
                    source["filename"] = signature[1]
                else:
                    source = {"type": "binding"}
            # Auxiliary single-checkpoint configuration is not immutable in the legacy importer.
            if model.get("config_source") and kind != "lora":
                source = {"type": "binding"}
        self.dependencies.append(
            {
                "id": ref,
                "kind": kind,
                "name": model["name"],
                "source": source,
                "family": model.get("family"),
                "license": model.get("license") or "Not specified",
                "size_bytes": model.get("size_bytes"),
                "files": [],
            }
        )
        self.seen[key] = ref
        return ref

    def model_settings(self, config, kind="text_model"):
        reference = config.pop("model_ref", None)
        identity = config.pop("model_id", None)
        if isinstance(reference, dict) and reference.get("kind") == "provider":
            config["model_ref"] = self.provider(reference)
        elif identity or (isinstance(reference, dict) and reference.get("model_id")):
            config["model_ref"] = self.model(identity or reference["model_id"], kind)

    def skill(self, identity):
        key = "skill:" + identity
        if key not in self.seen:
            record = self.store.get("skill", identity)
            ref = "skill-" + str(len(self.definitions) + 1)
            self.seen[key] = ref
            content = {
                k: record[k] for k in ("name", "description", "content", "group", "tags") if k in record
            }
            self.definitions.append({"id": ref, "kind": "skill", "name": record["name"], "content": content})
        return self.seen[key]

    def agent(self, identity, *, include_workspace=True):
        key = "agent:" + identity
        if key not in self.seen:
            record = self.store.get("agent", identity)
            ref = "agent-" + str(len(self.definitions) + 1)
            self.seen[key] = ref
            content = {
                k: record[k]
                for k in (
                    "name",
                    "description",
                    "instructions",
                    "model_id",
                    "model_ref",
                    "max_steps",
                    "max_seconds",
                    "context_mode",
                    "context_preference",
                    "context_target",
                    "context_window",
                    "context_limit",
                    "memory_reserve_mb",
                    "auto_compact",
                    "tools",
                )
                if k in record
            }
            self.model_settings(content)
            content["skill_refs"] = [self.skill(i) for i in record.get("skill_ids", [])]
            if include_workspace and record.get("workspace_id"):
                content["workspace_ref"] = self.resource("workspace", record["workspace_id"])
            # Requested tools are documentation; recipient permission grants remain empty.
            self.definitions.append({"id": ref, "kind": "agent", "name": record["name"], "content": content})
        return self.seen[key]

    def package(self, graph):
        for node in graph["nodes"]:
            config = node["config"]
            if node["kind"] == "models":
                ids = config.pop("ids", []) or [m["id"] for m in self.store.list("model")]
                config["model_refs"] = [
                    self.model(
                        i, "lora" if self.store.get("model", i).get("kind") == "lora" else "image_model"
                    )
                    for i in ids
                ]
            self.model_settings(config, "text_model" if node["kind"] == "text" else "image_model")
            lora = config.pop("lora_id", None)
            if lora:
                config["lora_ref"] = self.model(lora, "lora")
            agent = config.pop("agent_id", None)
            if agent:
                config["agent_ref"] = self.agent(
                    agent, include_workspace=not graph.get("dedicated_environment")
                )
            for kind in ("project", "workspace"):
                identity = config.pop(kind + "_id", None)
                if identity and not graph.get("dedicated_environment"):
                    config[kind + "_ref"] = self.resource(kind, identity)
        return {
            "format": "servus-workflow",
            "format_version": 1,
            "resolution": "locked",
            "workflow": graph,
            "dependencies": self.dependencies,
            "bindings_required": self.bindings,
            "definitions": self.definitions,
            "lock": {"version": 1, "dependencies": copy.deepcopy(self.dependencies), "files": []},
        }
