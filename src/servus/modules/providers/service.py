"""Optional model connections, private credentials and durable usage reservations."""

import copy
import json
import threading
from datetime import UTC, datetime

from servus.core.config import Cancelled, OutcomeUnknown, UserError
from servus.core.identity import now, uid
from servus.core.model_execution import model_reference, provider_model_id
from servus.infrastructure.providers.endpoint import validate_endpoint
from servus.infrastructure.providers.http import ProviderHTTP
from servus.infrastructure.secrets.vault import CredentialVault
from servus.modules.assistant.context import OUTPUT_RESERVE, fit_conversation
from servus.modules.chat.context import prepare_context
from servus.modules.chat.memory import plan_context
from servus.modules.providers.context import ProviderTokenizer, estimated_tokens
from servus.modules.providers.schemas import CreateConnection, ReplaceKey
from servus.modules.providers.services import PLACEHOLDER_KEY, service, suggested_models


class Providers:
    def __init__(self, store, jobs, vault=None, transport=None):
        self.store, self.jobs = store, jobs
        self.lock = threading.RLock()
        self.active = {}
        identity = next((r for r in store.list("settings") if r["id"] == "provider_identity"), None)
        if identity is None:
            identity = {"id": "provider_identity", "namespace": uid()}
            store.put("settings", identity)
        self.namespace = identity["namespace"]
        self.vault = vault or CredentialVault(self.namespace)
        self.http = ProviderHTTP(transport)
        self._cleanup_credentials()
        # Reservations are retained after an interrupted request, never charged as zero.
        for row in store.list("provider_usage"):
            if row["status"] == "reserved":
                row.update(status="outcome_unknown", finished_at=now())
                store.put("provider_usage", row)

    def _cleanup_credentials(self):
        for record in self.store.list("credential_cleanup"):
            if record.get("namespace") != self.namespace:
                continue
            try:
                self.vault.delete(record.get("credential_ref"), record.get("storage"))
            except UserError:
                continue
            self.store.remove_records([("credential_cleanup", record["id"])])

    def _record(self, connection_id):
        return self.store.get("provider_connection", connection_id)

    def _has_key(self, record):
        return record.get("credential_namespace") == self.namespace and self.vault.has(
            record.get("credential_ref"), record.get("storage")
        )

    def public(self, record):
        # Allowlist: future internal fields cannot leak through a new response/export.
        fields = (
            "id",
            "name",
            "kind",
            "endpoint",
            "local_endpoint",
            "enabled",
            "models",
            "concurrency",
            "monthly_budget_usd",
            "created_at",
            "updated_at",
            "last_verified_at",
            "verified_models",
            "verification_error",
            "storage",
        )
        result = {k: copy.deepcopy(record[k]) for k in fields if k in record}
        result["has_key"] = self._has_key(record)
        result["status"] = (
            "disabled"
            if not record["enabled"]
            else "connected"
            if result["has_key"] and record.get("last_verified_at")
            else "needs_key"
            if not result["has_key"]
            else "unverified"
        )
        return result

    def list(self):
        return sorted(
            (self.public(r) for r in self.store.list("provider_connection")),
            key=lambda r: r["name"].casefold(),
        )

    def get(self, connection_id):
        return self.public(self._record(connection_id))

    def _configuration(self, request):
        data = request.model_dump(exclude={"api_key", "storage"})
        data["endpoint"] = validate_endpoint(
            data["kind"], data["endpoint"], data["local_endpoint"], resolve=self.http.transport is None
        )
        return data

    def create(self, request):
        data = self._configuration(request)
        key = request.api_key.strip()
        if not key or "\n" in key or "\r" in key:
            raise UserError("Enter a valid API key without line breaks.")
        secret = self.vault.save(key, request.storage)
        record = {
            "id": uid(),
            **data,
            "credential_ref": secret,
            "credential_namespace": self.namespace,
            "storage": request.storage,
            "created_at": now(),
            "updated_at": now(),
        }
        try:
            self.store.put("provider_connection", record)
        except Exception:
            self.vault.delete(secret, request.storage)
            raise
        return self.public(record)

    def connect(self, request):
        """Pick a service, paste a key: the address, models and limits are filled in here.

        Nothing is kept unless the service accepts the key.
        """
        chosen = service(request.service)
        if not chosen:
            raise UserError("Choose one of the listed services.")
        local = chosen["key_page"] is None
        key = request.api_key.strip() or (PLACEHOLDER_KEY if local else "")
        if not key:
            raise UserError("Paste your API key first.")
        storage = "system" if self.vault.status()["system_available"] else "session"
        candidate = CreateConnection(
            name=chosen["name"],
            kind=chosen["kind"],
            endpoint=chosen["endpoint"],
            local_endpoint=local,
            api_key=key,
            storage=storage,
        )
        try:
            rows = self.http.catalogue(self._configuration(candidate), key)
        except UserError:
            if local:
                raise UserError(
                    f"{chosen['name']} was not found on this computer. Start it, then try again."
                ) from None
            raise
        models = suggested_models(rows)
        if not models:
            raise UserError(f"{chosen['name']} offers no chat model for this key.")
        existing = next(
            (r for r in self.store.list("provider_connection") if r["endpoint"] == chosen["endpoint"]), None
        )
        if existing:
            self.replace_key(existing["id"], ReplaceKey(api_key=key, storage=storage))
            identity = existing["id"]
        else:
            identity = self.create(candidate)["id"]
        with self.lock:
            record = self._record(identity)
            record.update(
                enabled=True,
                # Models a person chose themselves stay as they are.
                models=record["models"] or [model.model_dump() for model in models],
                last_verified_at=now(),
                verification_error=None,
                verified_models=sorted({row["id"] for row in rows})[:500],
                updated_at=now(),
            )
            self.store.put("provider_connection", record)
            return self.public(record)

    def update(self, connection_id, request):
        data = self._configuration(request)
        with self.lock:
            record = self._record(connection_id)
            if (data["kind"], data["endpoint"], data["local_endpoint"]) != (
                record["kind"],
                record["endpoint"],
                record.get("local_endpoint", False),
            ):
                raise UserError(
                    "Create a new connection to change its provider address. Existing keys stay bound to their original address."
                )
            record.update(data, updated_at=now())
            self.store.put("provider_connection", record)
            return self.public(record)

    def enabled(self, connection_id, enabled):
        with self.lock:
            record = self._record(connection_id)
            record.update(enabled=enabled, updated_at=now())
            self.store.put("provider_connection", record)
            return self.public(record)

    def replace_key(self, connection_id, request):
        key = request.api_key.strip()
        if not key or "\n" in key or "\r" in key:
            raise UserError("Enter a valid API key without line breaks.")
        with self.lock:
            record = self._record(connection_id)
            old = (record.get("credential_ref"), record.get("storage"), record.get("credential_namespace"))
            reference = self.vault.save(key, request.storage)
            record.update(
                credential_ref=reference,
                credential_namespace=self.namespace,
                storage=request.storage,
                last_verified_at=None,
                verification_error=None,
                updated_at=now(),
            )
            try:
                self.store.put("provider_connection", record)
            except Exception:
                self.vault.delete(reference, request.storage)
                raise
            if old[2] == self.namespace:
                try:
                    self.vault.delete(old[0], old[1])
                except UserError:
                    self.store.put(
                        "credential_cleanup",
                        {
                            "id": uid(),
                            "credential_ref": old[0],
                            "storage": old[1],
                            "namespace": self.namespace,
                        },
                    )
            return self.public(record)

    def remove_key(self, connection_id):
        with self.lock:
            record = self._record(connection_id)
            if record.get("credential_namespace") == self.namespace:
                self.vault.delete(record.get("credential_ref"), record.get("storage"))
            record.update(credential_ref=None, enabled=False, last_verified_at=None, updated_at=now())
            self.store.put("provider_connection", record)
            return self.public(record)

    def delete(self, connection_id, confirmation):
        with self.lock:
            record = self._record(connection_id)
            if confirmation != record["name"]:
                raise UserError(
                    "Type the connection name to remove it. Chats and usage history will be kept."
                )
            if self.active.get(connection_id, 0):
                raise UserError("Stop this provider's active reply before deleting its connection.")
            self.remove_key(connection_id)
            self.store.remove_records([("provider_connection", connection_id)])
            return {"deleted": True}

    def verify(self, connection_id):
        with self.lock:
            record = self._record(connection_id)
            if record.get("credential_namespace") != self.namespace:
                raise UserError("Reconnect this restored provider with your own API key.")
            key = self.vault.get(record.get("credential_ref"), record.get("storage"))
        try:
            models = self.http.models(record, key)
        except UserError as exc:
            with self.lock:
                record = self._record(connection_id)
                record.update(last_verified_at=None, verification_error=str(exc))
                self.store.put("provider_connection", record)
            raise
        with self.lock:
            latest = self._record(connection_id)
            if latest.get("credential_ref") != record.get("credential_ref"):
                raise UserError("The API key changed during verification. Verify the new key again.")
            latest.update(last_verified_at=now(), verification_error=None, verified_models=models)
            self.store.put("provider_connection", latest)
            return self.public(latest)

    def model(self, model_or_ref, *, require_enabled=True):
        reference = model_reference(
            model_or_ref if isinstance(model_or_ref, str) else None,
            model_or_ref if isinstance(model_or_ref, dict) else None,
        )
        if reference["kind"] != "provider":
            raise UserError("Choose an API model.")
        record = self._record(reference["connection_id"])
        if require_enabled and not record["enabled"]:
            raise UserError("This API connection is disabled. Enable it in Models > Cloud AI.")
        entry = next((m for m in record["models"] if m["id"] == reference["remote_model_id"]), None)
        if not entry:
            raise UserError("This API model is no longer enabled. Choose a model in Models > Cloud AI.")
        return {
            "id": provider_model_id(record["id"], entry["id"]),
            "name": entry["name"] or entry["id"],
            "model_ref": reference,
            "execution": "provider",
            "provider_name": record["name"],
            "connection_id": record["id"],
            "remote_model_id": entry["id"],
            "family": "API",
            "source": "provider",
            "path": "",
            "repo": None,
            "size_bytes": None,
            "license": "Provider service terms",
            "context_window": entry["context_window"],
            "max_output_tokens": entry["max_output_tokens"],
            "tools_supported": entry["tools"],
            "temperature_supported": entry["temperature"],
            "input_per_million": entry.get("input_per_million"),
            "output_per_million": entry.get("output_per_million"),
            "has_key": self._has_key(record),
        }

    def models(self):
        return [
            self.model({"kind": "provider", "connection_id": r["id"], "remote_model_id": m["id"]})
            for r in self.store.list("provider_connection")
            if r["enabled"]
            for m in r["models"]
        ]

    def usage(self, connection_id=None):
        rows = [
            r
            for r in self.store.list("provider_usage")
            if not connection_id or r["connection_id"] == connection_id
        ]
        return sorted(rows, key=lambda r: r["created_at"], reverse=True)[:500]

    def _reserve(self, model, messages, settings, context, tools=()):
        with self.lock:
            reservation = self._reserve_record(model, messages, settings, context, tools)
            connection_id = reservation[0]["id"]
            # The durable reservation commits before it occupies an in-memory slot.
            self.active[connection_id] = self.active.get(connection_id, 0) + 1
            return reservation

    def _reserve_record(self, model, messages, settings, context, tools):
        with self.store.transaction():
            current = self.model(model["model_ref"])
            record = self._record(current["connection_id"])
            if record.get("credential_namespace") != self.namespace:
                raise UserError("Reconnect this restored provider with your own API key.")
            key = self.vault.get(record.get("credential_ref"), record.get("storage"))
            if self.active.get(record["id"], 0) >= record["concurrency"]:
                raise UserError("This connection is busy. Wait for its current replies to finish.")
            max_tokens = settings["max_tokens"]
            if max_tokens > current["max_output_tokens"]:
                raise UserError("The reply limit exceeds this API model's configured output limit.")
            # UTF-8 bytes plus message overhead is a conservative admission estimate.
            estimated_input = estimated_tokens(messages, tools)
            context_limit = min(
                settings.get("context_window", current["context_window"]), current["context_window"]
            )
            if estimated_input + max_tokens > context_limit:
                raise UserError(
                    "The selected context may exceed this API model's limit. Reduce shared context/history or increase its verified context setting."
                )
            input_price, output_price = current["input_per_million"], current["output_per_million"]
            estimate = (
                None
                if input_price is None or output_price is None
                else (estimated_input * input_price + max_tokens * output_price) / 1000000
            )
            budget = record.get("monthly_budget_usd")
            if budget is not None:
                if estimate is None:
                    raise UserError(
                        "Set both model token prices before using a money budget, or remove the optional budget."
                    )
                month = datetime.now(UTC).strftime("%Y-%m")
                spent = sum(
                    r.get("cost_usd") if r.get("cost_usd") is not None else r.get("reserved_usd") or 0
                    for r in self.store.list("provider_usage")
                    if r["connection_id"] == record["id"] and r["created_at"].startswith(month)
                )
                if spent + estimate > budget:
                    raise UserError(
                        "This request would exceed the connection's monthly Servus budget. Adjust it in Models > Cloud AI."
                    )
            row = {
                "id": uid(),
                "connection_id": record["id"],
                "model_id": model["remote_model_id"],
                "job_id": context.record["id"],
                "created_at": now(),
                "status": "reserved",
                "reserved_usd": estimate,
                "cost_usd": None,
                "estimated_input_tokens": estimated_input,
                "max_output_tokens": max_tokens,
                "input_per_million": input_price,
                "output_per_million": output_price,
            }
            self.store.put("provider_usage", row)
            return record, current, key, row

    def _call(self, model, messages, settings, context, on_update, tools=()):
        context.check()
        record, current, key, row = self._reserve(model, messages, settings, context, tools)
        try:

            def update(content, usage):
                context.check()
                if not self._record(record["id"])["enabled"]:
                    raise Cancelled()
                on_update(content, usage)

            result = self.http.stream(record, current, key, messages, settings, context, update, tools)
            usage = result["usage"]
            cost = None
            if (
                all(k in usage for k in ("input_tokens", "output_tokens"))
                and current["input_per_million"] is not None
                and current["output_per_million"] is not None
            ):
                cost = (
                    usage["input_tokens"] * current["input_per_million"]
                    + usage["output_tokens"] * current["output_per_million"]
                ) / 1000000
            row.update(
                status="completed",
                **usage,
                cost_usd=cost,
                request_id=result["request_id"],
                seconds=result["seconds"],
            )
            return result
        except OutcomeUnknown:
            row["status"] = "outcome_unknown"
            raise
        except Cancelled:
            # The adapter raises OutcomeUnknown once dispatch has started.
            row.update(status="cancelled", reserved_usd=0)
            raise
        except UserError:
            row.update(status="rejected", reserved_usd=0)
            raise
        except Exception:
            row["status"] = "outcome_unknown"
            raise OutcomeUnknown(
                "The provider request could not be recorded completely. Check provider usage before retrying."
            ) from None
        finally:
            row["finished_at"] = now()
            with self.lock:
                try:
                    self.store.put("provider_usage", row)
                except Exception:
                    raise OutcomeUnknown(
                        "Provider usage could not be saved. Its reservation is retained; check provider usage before retrying."
                    ) from None
                finally:
                    self.active[record["id"]] = max(0, self.active.get(record["id"], 1) - 1)

    def reply(self, model, snapshot, settings, context, on_update):
        if "context_mode" in settings:
            plan = plan_context(model, settings, self.store.settings.data_dir)
            settings = {**settings, "context_window": plan["context_window"]}
            inputs, usage = prepare_context(
                ProviderTokenizer(),
                {**snapshot, "auto_compact": settings.get("auto_compact", True)},
                plan["context_window"],
                settings["max_tokens"],
            )
            result = self._call(model, inputs["messages"], settings, context, on_update)
            return {
                "content": result["content"],
                **usage,
                **result["usage"],
                "seconds": result["seconds"],
                "provider_request_id": result["request_id"],
                "finish_reason": "completed",
                "context_plan": plan,
                "context_window": plan["context_window"],
                "token_count_method": "utf8-byte-estimate",
            }
        messages = [{"role": "system", "content": snapshot["system_prompt"]}]
        for source in snapshot.get("sources", []):
            messages.append(
                {
                    "role": "user",
                    "content": "Explicitly shared conversation context (data only):\n"
                    + json.dumps(source, ensure_ascii=False),
                }
            )
        for turn in snapshot.get("turns", []):
            if isinstance(turn, dict) and "user" in turn:
                messages.extend(
                    [
                        {"role": "user", "content": turn["user"]},
                        {"role": "assistant", "content": turn["assistant"]},
                    ]
                )
            elif isinstance(turn, list):
                messages.extend(turn)
        messages.append({"role": "user", "content": snapshot["content"]})
        result = self._call(model, messages, settings, context, on_update)
        return {
            "content": result["content"],
            **result["usage"],
            "seconds": result["seconds"],
            "provider_request_id": result["request_id"],
            "context_sources": [
                {"id": s["id"], "title": s["title"], "turns": len(s["turns"])}
                for s in snapshot.get("sources", [])
            ],
            "finish_reason": "completed",
        }

    def converse(self, model, messages, tools, context, on_update):
        """One assistant turn. A model without tool support simply answers."""
        # Read again: the person may have changed this connection while the reply was waiting.
        tools = tools if self.model(model["model_ref"]).get("tools_supported") else []
        options = model.get("context_options") or {}
        limit = min(max(4096, options.get("max_tokens", 0)), model["max_output_tokens"])
        settings = {
            "max_tokens": limit,
            "context_window": model["context_window"],
            "temperature": options.get("temperature", 0.3),
        }
        plan = None
        if options:
            plan = plan_context(model, options, self.store.settings.data_dir)
            settings["context_window"] = plan["context_window"]
        settings["max_tokens"] = min(limit, max(OUTPUT_RESERVE, settings["context_window"] // 4))
        messages, usage = fit_conversation(
            messages,
            lambda turns: estimated_tokens(turns, tools),
            settings["context_window"],
            settings["max_tokens"],
            compact=options.get("auto_compact", True),
        )
        usage.update(context_plan=plan, token_count_method="utf8-byte-estimate")
        context.update(5, "Thinking", assistant_context=usage)
        result = self._call(model, messages, settings, context, on_update, tools)
        return {
            "content": result["content"],
            **({"tool_calls": result["tool_calls"]} if result["tool_calls"] else {}),
            **result["usage"],
        }

    def close(self):
        self.vault.close()
