import hashlib
import json
import re
import threading
from datetime import UTC, datetime, timedelta
from pathlib import Path
from urllib.parse import quote, urlparse

import httpx
import jsonschema
import yaml

from servus.core.config import OutcomeUnknown, UserError
from servus.core.identity import now, uid
from servus.modules.extensions.client import communicate
from servus.modules.extensions.guide import GUIDE, GUIDE_DESCRIPTION, PREVIOUS_GUIDE
from servus.modules.extensions.lifecycle import ExtensionLifecycle, locked
from servus.modules.extensions.policies import requires_confirmation
from servus.modules.extensions.schemas import Connection, Skill


def read_source(source, kind):
    """Fetch just the declarative file, pinned to an immutable GitHub commit."""
    if not source.startswith(("http://", "https://")):
        path = Path(source).expanduser()
        if path.is_dir():
            path /= "SKILL.md" if kind == "skill" else "mcp.json"
        if path.is_symlink() or not path.is_file() or path.stat().st_size > 65536:
            raise UserError("Choose a regular SKILL.md or mcp.json file under 64 KiB.")
        return path.read_text(encoding="utf-8-sig"), {"source": str(path.resolve()), "revision": None}
    parsed = urlparse(source)
    if parsed.scheme != "https" or parsed.hostname != "github.com" or parsed.username or parsed.query:
        raise UserError("Use a public https://github.com/owner/repo link or a local file.")
    parts = parsed.path.strip("/").split("/")
    if len(parts) < 2 or not all(re.fullmatch(r"[\w.-]+", p) for p in parts[:2]):
        raise UserError("Enter a GitHub repository or blob link.")
    owner, repo = parts[:2]
    repo = repo.removesuffix(".git")
    ref, filename = "HEAD", "SKILL.md" if kind == "skill" else "mcp.json"
    if len(parts) > 2:
        if len(parts) < 5 or parts[2] != "blob":
            raise UserError(
                "Use a repository root or /blob/COMMIT/path link. For branch names with slashes, use its commit hash."
            )
        ref, filename = parts[3], "/".join(parts[4:])
    with httpx.Client(timeout=20, follow_redirects=False) as http:
        response = http.get(
            f"https://api.github.com/repos/{owner}/{repo}/commits/{quote(ref, safe='')}",
            headers={"Accept": "application/vnd.github+json"},
        )
        if response.status_code != 200:
            raise UserError(
                "GitHub could not resolve that public repository/revision. Check the link or try again after the rate limit resets."
            )
        revision = response.json().get("sha", "")
        if not re.fullmatch(r"[0-9a-f]{40}", revision):
            raise UserError("GitHub did not return an immutable commit.")
        with http.stream(
            "GET", f"https://raw.githubusercontent.com/{owner}/{repo}/{revision}/{quote(filename, safe='/')}"
        ) as result:
            if result.status_code != 200:
                raise UserError(
                    "The selected SKILL.md or mcp.json file was not found. Use its GitHub blob link."
                )
            chunks, length = [], 0
            for chunk in result.iter_bytes():
                length += len(chunk)
                if length > 65536:
                    raise UserError("Extension files must be under 64 KiB.")
                chunks.append(chunk)
    return b"".join(chunks).decode("utf-8-sig"), {"source": source, "revision": revision}


class Extensions(ExtensionLifecycle):
    def __init__(self, store, hardware):
        self.store, self.hardware = store, hardware
        self.lock = threading.RLock()
        self.active = {}
        self.root = store.settings.data_dir / "extensions"
        self.root.mkdir(exist_ok=True)
        self.client = communicate
        self.providers = None
        self.sandboxes = None
        for kind in ("extension_event", "extension_approval"):
            for record in store.list(kind):
                if record["status"] == "running":
                    record.update(status="interrupted", finished_at=now())
                    store.put(kind, record)
        preferences = next((s for s in store.list("settings") if s["id"] == "extension_preferences"), {})
        if not preferences.get("guide_removed"):
            self.ensure_guide()

    @locked
    def ensure_guide(self):
        existing = next((s for s in self.store.list("skill") if s["id"] == "servus-guide"), None)
        if not existing:
            self.save_skill(
                Skill(
                    name="Servus guide",
                    description=GUIDE_DESCRIPTION,
                    content=GUIDE,
                    group="Getting started",
                    tags=["guide"],
                ),
                "servus-guide",
                {"source": "Bundled with Servus", "license": "MIT"},
            )
        else:
            changes = {}
            if "group" not in existing:
                changes.update(group="Getting started", tags=existing.get("tags", ["guide"]))
            if existing.get("source") == "Bundled with Servus" and existing["content"] == PREVIOUS_GUIDE:
                changes["content"] = GUIDE
                if existing.get("description") == "Understand your hardware, models and workspace.":
                    changes["description"] = GUIDE_DESCRIPTION
            if changes:
                self._persist_skill({**existing, **changes, "updated_at": now()})
        self.store.put("settings", {"id": "extension_preferences", "guide_removed": False})

    def models(self, ids):
        known = {m["id"] for kind in ["model", "text_model"] for m in self.store.list(kind)}
        if self.providers:
            for model_id in set(ids) - known:
                self.providers.model(model_id, require_enabled=False)
                known.add(model_id)
        if set(ids) - known:
            raise UserError("One of the selected models is no longer installed.")

    def model_catalog(self):
        result = [
            {"id": m["id"], "name": m["name"], "type": kind}
            for kind in ("model", "text_model")
            for m in self.store.list(kind)
        ]
        if self.providers:
            result.extend(
                {"id": m["id"], "name": m["name"], "type": "provider"} for m in self.providers.models()
            )
        return result

    def communicate(self, record, tool=None, arguments=None):
        if record["transport"] == "sandbox":
            if not self.sandboxes or not record.get("workspace_id"):
                raise UserError("Choose an isolated workspace for this MCP server.")
            return self.sandboxes.mcp_exchange(record, tool, arguments)
        return self.client(record, tool, arguments)

    @staticmethod
    def skill_document(record):
        front = yaml.safe_dump(
            {
                "name": record["name"],
                "description": record["description"],
                "group": record.get("group", ""),
                "tags": record.get("tags", []),
                "license": record.get("license", "User supplied"),
            },
            allow_unicode=True,
            sort_keys=False,
        )
        return "---\n" + front + "---\n" + record["content"]

    @locked
    def save_skill(self, request, skill_id=None, provenance=None):
        self.models(request.model_ids)
        skill_id = skill_id or uid()
        old = next((r for r in self.store.list("skill") if r["id"] == skill_id), {})
        record = {**old, **request.model_dump(), "id": skill_id, "updated_at": now(), **(provenance or {})}
        return self._persist_skill(record)

    def _persist_skill(self, record):
        folder = self.root / "skills" / record["id"]
        record["path"] = str(folder / "SKILL.md")
        self.owned_files("skills", record)
        folder.mkdir(parents=True, exist_ok=True)
        return self.store.persist_documents(
            "skill",
            record,
            [
                (Path(record["path"]), self.skill_document(record)),
                (folder / "binding.json", {k: v for k, v in record.items() if k != "content"}),
            ],
        )

    @locked
    def save_connection(self, request, connection_id=None, provenance=None):
        if connection_id and self.active.get(connection_id):
            raise UserError(
                "Wait for this server's current call or discovery to finish before changing its configuration. The on/off switch is still available."
            )
        self.models(request.model_ids)
        if any(len(arg) > 1000 for arg in request.args):
            raise UserError("Command arguments must be under 1,000 characters each.")
        if request.token_env and not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", request.token_env):
            raise UserError("Use an environment variable name, not the token value.")
        if request.transport == "http":
            parsed = urlparse(request.url)
            if (
                not parsed.hostname
                or parsed.username
                or parsed.password
                or parsed.query
                or parsed.fragment
                or (
                    parsed.scheme != "https"
                    and not (parsed.scheme == "http" and parsed.hostname in {"localhost", "127.0.0.1", "::1"})
                )
            ):
                raise UserError(
                    "Use HTTPS, or HTTP on localhost. Put tokens in an environment variable; URLs cannot contain credentials or query strings."
                )
        elif not request.command.strip():
            raise UserError("Enter the executable for the locally installed MCP server.")
        if request.transport == "sandbox":
            if not self.sandboxes or not request.workspace_id:
                raise UserError("Choose the isolated workspace containing this MCP server.")
            self.sandboxes.get(request.workspace_id)
            if request.cwd or request.token_env:
                raise UserError(
                    "Isolated MCP servers use their workspace and cannot receive host environment credentials."
                )
        connection_id = connection_id or uid()
        old = next((r for r in self.store.list("mcp_connection") if r["id"] == connection_id), {})
        changed = any(
            old.get(k) != getattr(request, k)
            for k in ["transport", "url", "command", "args", "cwd", "token_env", "workspace_id"]
        )
        tools = [] if changed else old.get("tools", [])
        known = {t["name"] for t in tools}
        if set(request.allowed_tools) - known:
            raise UserError("Discover the server's current tools before allowing them.")
        record = {
            **old,
            **request.model_dump(),
            "id": connection_id,
            "tools": tools,
            "updated_at": now(),
            **(provenance or {}),
        }
        record["path"] = str(self.root / f"mcp-{connection_id}.json")
        self.owned_files("connections", record)
        if not record["enabled"]:
            self.revoke_approvals(connection_id)
        return self.store.persist("mcp_connection", record, Path(record["path"]))

    def install(self, request):
        try:
            text, origin = read_source(request.source, request.kind)
            origin["sha256"] = hashlib.sha256(text.encode()).hexdigest()
            if request.kind == "skill":
                meta, body = {}, text
                if text.startswith("---"):
                    pieces = text.split("---", 2)
                    if len(pieces) == 3:
                        meta, body = yaml.safe_load(pieces[1]) or {}, pieces[2].strip()
                if not isinstance(meta, dict):
                    raise UserError("Skill front matter must be a name/description mapping.")
                origin["license"] = str(meta.get("license", "Not declared"))[:100]
                return self.save_skill(
                    Skill(
                        name=meta.get("name", "Imported skill"),
                        description=meta.get("description", ""),
                        content=body,
                        group=meta.get("group", ""),
                        tags=meta.get("tags", []),
                    ),
                    provenance=origin,
                )
            data = json.loads(text)
            if not isinstance(data, dict):
                raise UserError("MCP configuration must be a JSON object.")
            # Human-readable Servus format; explicit fields, no implicit package installation.
            data.update(enabled=False, model_ids=[], allowed_tools=[], confirmation_tools=[])
            return self.save_connection(Connection.model_validate(data), provenance=origin)
        except UserError:
            raise
        except (ValueError, OSError, yaml.YAMLError, httpx.HTTPError) as exc:
            raise UserError(
                "Could not import this extension. Check UTF-8 content and the documented SKILL.md / mcp.json format."
            ) from exc

    def discover(self, connection_id):
        with self.operation(connection_id) as record:
            tools = self.communicate(record)
            if len(json.dumps(tools)) > 256000:
                raise UserError("The server's tool catalogue is too large (256 KiB limit).")
            with self.lock:
                record = self.store.get("mcp_connection", connection_id)
                record.update(tools=tools, checked_at=now())
                record["allowed_tools"] = [
                    n for n in record["allowed_tools"] if n in {t["name"] for t in tools}
                ]
                return self.store.persist(
                    "mcp_connection", record, self.owned_files("connections", record)[0]
                )

    @locked
    def forget_model(self, model_id):
        """Drop a removed model from every skill and tool server that was assigned to it."""
        for skill in self.store.list("skill"):
            if model_id in skill.get("model_ids", []):
                skill["model_ids"] = [m for m in skill["model_ids"] if m != model_id]
                self._persist_skill(skill)
        for record in self.store.list("mcp_connection"):
            if model_id in record.get("model_ids", []):
                record["model_ids"] = [m for m in record["model_ids"] if m != model_id]
                self.store.persist("mcp_connection", record, self.owned_files("connections", record)[0])

    def instructions(self, model_id, skill_ids=None):
        skills = [
            r
            for r in self.store.list("skill")
            if r["enabled"]
            and model_id in r["model_ids"]
            and (skill_ids is None or r["id"] in skill_ids)
            # The unedited guide is long and describes Servus itself; servus_help answers that on demand.
            and not (r["id"] == "servus-guide" and r["content"] in (GUIDE, PREVIOUS_GUIDE))
        ]
        text = "\n\n".join(f"MODEL SKILL: {r['name']}\n{r['content']}" for r in skills)
        if len(text) > 24000:
            raise UserError("Selected skills exceed 24,000 characters. Disable some skills for this model.")
        return text, [
            {"id": s["id"], "name": s["name"], "sha256": hashlib.sha256(s["content"].encode()).hexdigest()}
            for s in skills
        ]

    def available(self, model_id, actor=None):
        allowed = None
        workspace_id = None
        if actor and actor.get("chat_id"):
            chat = self.store.get("chat", actor["chat_id"])
            if chat.get("model_id") != model_id or not chat.get("assistant_enabled"):
                return []
            allowed = chat.get("mcp_tools")
            workspace_id = chat.get("workspace_id")
        if actor and actor.get("source") == "agent":
            run = self.store.get("agent_run", actor["agent_run_id"])
            definition = self.store.get("agent", actor["agent_id"])
            if (
                not definition.get("enabled")
                or not (
                    run.get("status") == "running"
                    or (run.get("status") == "completed" and run.get("awaiting_confirmation"))
                )
                or run.get("model_id") != model_id
            ):
                return []
            allowed = list(set(run.get("mcp_tools", [])) & set(definition.get("mcp_tools", [])))
            workspace_id = run.get("workspace_id")
        return [
            {"connection_id": r["id"], "server": r["name"], **t}
            for r in self.store.list("mcp_connection")
            if r["enabled"]
            and model_id in r["model_ids"]
            and (
                not actor
                or r["transport"] != "sandbox"
                or (
                    r.get("workspace_id") == workspace_id
                    and self.sandboxes
                    and self.sandboxes.get(workspace_id).get("assistant_enabled")
                )
            )
            for t in r.get("tools", [])
            if t["name"] in r["allowed_tools"] and (allowed is None or r["id"] + ":" + t["name"] in allowed)
        ]

    def call(self, model_id, request, actor):
        with self.operation(request.connection_id):
            return self._call(model_id, request, actor)

    def _call(self, model_id, request, actor):
        record = self.store.get("mcp_connection", request.connection_id)
        tool = next(
            (
                t
                for t in self.available(model_id, actor)
                if t["connection_id"] == record["id"] and t["name"] == request.tool
            ),
            None,
        )
        if not tool:
            raise UserError("This MCP tool is not enabled and allowed for the current model.")
        schema = tool.get("inputSchema", {})
        if any(key in json.dumps(schema) for key in ["$ref", "$dynamicRef", "$recursiveRef"]):
            # Validate only self-contained schemas. No network resolution of server-provided references.
            refs = re.findall(r'"\$(?:ref|dynamicRef|recursiveRef)"\s*:\s*"([^"]+)"', json.dumps(schema))
            if any(not ref.startswith("#") for ref in refs):
                raise UserError("External JSON schema references are not supported.")
        if len(json.dumps(request.arguments)) > 64000:
            raise UserError("External tool arguments must be under 64,000 characters.")
        try:
            jsonschema.validate(request.arguments, schema)
        except (jsonschema.ValidationError, jsonschema.SchemaError) as exc:
            raise UserError("Arguments do not match this MCP tool's discovered schema.") from exc
        needs_confirmation = requires_confirmation(tool, record)
        if needs_confirmation:
            approval = {
                "id": uid(),
                "connection_id": record["id"],
                "server": record["name"],
                "tool": request.tool,
                "arguments": request.arguments,
                "model_id": model_id,
                "actor": actor,
                "status": "pending",
                "created_at": now(),
                "expires_at": (datetime.now(UTC) + timedelta(hours=1)).isoformat(),
                "connection_hash": self.signature(record),
            }
            with self.lock:
                if not any(
                    t["connection_id"] == record["id"] and t["name"] == request.tool
                    for t in self.available(model_id)
                ):
                    raise UserError(
                        "This connection or tool was switched off before the request was prepared."
                    )
                self.store.put("extension_approval", approval)
            return {
                "confirmation_required": True,
                "approval_id": approval["id"],
                "message": "This external tool needs your confirmation in Extensions → Pending actions. It has not run.",
            }
        return self.execute(record, request.tool, request.arguments, actor, model_id)

    @staticmethod
    def signature(record):
        return hashlib.sha256(
            json.dumps(
                {
                    k: record.get(k)
                    for k in [
                        "transport",
                        "url",
                        "command",
                        "args",
                        "cwd",
                        "token_env",
                        "workspace_id",
                        "tools",
                    ]
                },
                sort_keys=True,
            ).encode()
        ).hexdigest()

    def execute(self, record, tool, arguments, actor, model_id):
        event = {
            "id": uid(),
            "created_at": now(),
            "connection_id": record["id"],
            "server": record["name"],
            "tool": tool,
            "arguments": arguments,
            "actor": actor,
            "status": "running",
        }
        with self.lock:
            if not any(
                t["connection_id"] == record["id"] and t["name"] == tool
                for t in self.available(model_id, actor)
            ):
                raise UserError("This connection or tool was switched off before the call started.")
            self.store.put("extension_event", event)
        try:
            result = self.communicate(record, tool, arguments)
            if result.get("isError"):
                raise UserError(
                    "The external MCP tool reported an error. Inspect that server before retrying."
                )
            event.update(status="completed", finished_at=now())
            rendered = json.dumps(result)
            return result if len(rendered) <= 32000 else {"message": rendered[:32000], "truncated": True}
        except OutcomeUnknown:
            event.update(status="outcome_unknown", finished_at=now())
            raise
        except UserError:
            event.update(status="failed", finished_at=now())
            raise
        finally:
            self.store.put("extension_event", event)

    def confirm(self, approval_id, confirmation):
        approval = self.store.get("extension_approval", approval_id)
        with self.operation(approval["connection_id"]):
            return self._confirm(approval_id, confirmation)

    def _confirm(self, approval_id, confirmation):
        with self.store.lock:
            approval = self.store.get("extension_approval", approval_id)
            if approval["status"] != "pending" or datetime.fromisoformat(
                approval["expires_at"]
            ) < datetime.now(UTC):
                raise UserError("This request is no longer pending. Ask for a new request.")
            if confirmation != approval["tool"]:
                raise UserError("Type the exact tool name to confirm.")
            record = self.store.get("mcp_connection", approval["connection_id"])
            if self.signature(record) != approval["connection_hash"] or not any(
                t["name"] == approval["tool"] and t["connection_id"] == record["id"]
                for t in self.available(approval["model_id"], approval["actor"])
            ):
                raise UserError("The server or its permissions changed. Ask for a new request.")
            approval["status"] = "running"
            self.store.put("extension_approval", approval)
        try:
            result = self.execute(
                record,
                approval["tool"],
                approval["arguments"],
                {**approval["actor"], "confirmed_by": "human", "approval_id": approval_id},
                approval["model_id"],
            )
            approval.update(status="completed", result=result)
            return approval
        except OutcomeUnknown:
            approval["status"] = "outcome_unknown"
            raise
        except UserError:
            approval["status"] = "failed"
            raise
        finally:
            self.store.put("extension_approval", approval)

    def starter_skill(self, model_id):
        self.ensure_guide()
        skill = self.store.get("skill", "servus-guide")
        skill["model_ids"] = list(set([*skill["model_ids"], model_id]))
        skill["enabled"] = True
        self.save_skill(
            Skill.model_validate({k: v for k, v in skill.items() if k in Skill.model_fields}), "servus-guide"
        )

    def reject(self, approval_id):
        with self.lock, self.store.transaction():
            approval = self.store.get("extension_approval", approval_id)
            if approval["status"] != "pending":
                raise UserError("This request is no longer pending.")
            approval["status"] = "rejected"
            return self.store.put("extension_approval", approval)

    def update_skill(self, skill_id, request):
        with self.lock:
            self.store.get("skill", skill_id)
            return self.save_skill(request, skill_id)

    def update_connection(self, connection_id, request):
        with self.lock:
            self.store.get("mcp_connection", connection_id)
            return self.save_connection(request, connection_id)
