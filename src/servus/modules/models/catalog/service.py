import threading

from servus.core.config import UserError
from servus.core.identity import now
from servus.infrastructure.huggingface.source import parse_source
from servus.modules.models.catalog.metadata import fit, key, normalize
from servus.modules.models.catalog.provider import SEEDS, TASKS, HubCatalog


class Catalog:
    def __init__(self, store, jobs, hardware, provider=None):
        self.store, self.jobs, self.hardware = store, jobs, hardware
        self.provider = provider or HubCatalog()
        self.lock = threading.RLock()
        jobs.retry_handlers["catalog-refresh"] = lambda payload, token: self.refresh(**payload)

    def status(self):
        hardware = self.hardware.profile()
        installed = {
            m.get("repo"): m
            for kind in ("model", "text_model")
            for m in self.store.list(kind)
            if m.get("repo")
        }
        records = self.store.list("catalog_model")
        preferences = next(
            (r for r in self.store.list("settings") if r["id"] == "catalog"),
            {"id": "catalog", "auto_refresh": True},
        )
        state = next(iter(self.store.list("catalog_state")), {})
        downloads = {}
        for job in sorted(self.store.list("job"), key=lambda j: j.get("created_at", "")):
            if job["kind"] in {"download", "text-download"}:
                source = ((job.get("payload") or {}).get("request") or {}).get("source")
                if source:
                    try:
                        downloads[parse_source(source)[0]] = job
                    except UserError:
                        pass
        return {
            "items": [
                {
                    **r,
                    "fit": fit(r, hardware),
                    "installed_id": installed.get(r["repo"], {}).get("id"),
                    "download_job": downloads.get(r["repo"]),
                }
                for r in records
            ],
            "tasks": TASKS,
            "preferences": preferences,
            "state": state,
            "jobs": [j for j in self.store.list("job") if j["kind"] == "catalog-refresh"][:10],
        }

    def refresh(self, query="", task="", repos=None, search=False):
        if task and task not in TASKS:
            raise UserError("Choose a supported catalog task filter.")
        repositories = list(dict.fromkeys(parse_source(r)[0] for r in (repos or [])))
        with self.lock:
            active = [
                j
                for j in self.store.list("job")
                if j["kind"] == "catalog-refresh" and j["status"] in {"queued", "running"}
            ]
            if active:
                return active[0]
            payload = {"query": query, "task": task, "repos": repositories, "search": search}

            def work(context):
                state = {"id": "latest", "attempted_at": now(), "errors": [], "updated": 0}
                previous = next(iter(self.store.list("catalog_state")), {})
                state["last_success"] = previous.get("last_success")
                try:
                    targets = (
                        self.provider.search(query, task, 30)
                        if search
                        else repositories
                        or list(
                            dict.fromkeys(
                                [r for r, _ in SEEDS]
                                + [
                                    r["repo"]
                                    for r in sorted(
                                        self.store.list("catalog_model"),
                                        key=lambda r: r.get("refreshed_at", ""),
                                    )
                                ]
                            )
                        )[:100]
                    )
                    for index, repo in enumerate(targets):
                        context.check()
                        context.update(100 * index / max(1, len(targets)), f"Refreshing {repo}")
                        try:
                            record = normalize(self.provider.inspect(repo))
                            context.check()
                            self.store.put("catalog_model", record)
                            state["updated"] += 1
                        except UserError as exc:
                            state["errors"].append({"repo": repo, "message": str(exc)})
                        except (TypeError, ValueError, KeyError, AttributeError):
                            state["errors"].append(
                                {"repo": repo, "message": "Invalid publisher metadata; previous entry kept."}
                            )
                    if state["updated"] or not targets:
                        state["last_success"] = now()
                    if targets and not state["updated"]:
                        raise UserError(
                            "No catalog entries could be refreshed. Cached entries were kept. Check your connection and retry."
                        )
                    return {"catalog": True, "updated": state["updated"], "errors": state["errors"]}
                finally:
                    self.store.put("catalog_state", state)

            return self.jobs.submit(
                "catalog-refresh", "Updating model database", work, lane="download", payload=payload
            )

    def record(self, repo):
        return self.store.get("catalog_model", key(parse_source(repo)[0]))

    def configure(self, auto_refresh):
        return self.store.put("settings", {"id": "catalog", "auto_refresh": auto_refresh})
