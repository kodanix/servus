import ctypes
import hashlib
import os
import threading
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path

from servus.core.config import APPLICATION_ROOT, UserError
from servus.core.identity import now, uid


def allocated(path, stat):
    if os.name == "nt":
        from ctypes import wintypes

        class StandardInfo(ctypes.Structure):
            _fields_ = [
                ("allocation", ctypes.c_longlong),
                ("end", ctypes.c_longlong),
                ("links", wintypes.DWORD),
                ("delete_pending", ctypes.c_ubyte),
                ("directory", ctypes.c_ubyte),
            ]

        kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        create = kernel.CreateFileW
        create.argtypes = [
            wintypes.LPCWSTR,
            wintypes.DWORD,
            wintypes.DWORD,
            ctypes.c_void_p,
            wintypes.DWORD,
            wintypes.DWORD,
            wintypes.HANDLE,
        ]
        create.restype = wintypes.HANDLE
        info = kernel.GetFileInformationByHandleEx
        info.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
        info.restype = wintypes.BOOL
        close = kernel.CloseHandle
        close.argtypes = [wintypes.HANDLE]
        close.restype = wintypes.BOOL
        handle = create(str(path), 0x80, 7, None, 3, 0, None)
        if handle == ctypes.c_void_p(-1).value:
            return None
        try:
            result = StandardInfo()
            if info(handle, 1, ctypes.byref(result), ctypes.sizeof(result)):
                return result.allocation
            return None
        finally:
            close(handle)
    return getattr(stat, "st_blocks", (stat.st_size + 511) // 512) * 512


def linked(path):
    return path.is_symlink() or (hasattr(path, "is_junction") and path.is_junction())


class Insights:
    def __init__(self, store, hardware):
        self.store, self.hardware = store, hardware
        self.pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="servus-storage")
        self.lock = threading.RLock()
        self.stop = threading.Event()
        self.state = {"status": "idle", "files_scanned": 0, "snapshot": None}

    def close(self):
        self.stop.set()
        self.pool.shutdown(wait=True)

    def status(self):
        with self.lock:
            return dict(self.state)

    def start(self, include_app=False):
        with self.lock:
            if self.state["status"] == "scanning":
                return self.status()
            self.state.update(status="scanning", files_scanned=0, error=None)
            self.pool.submit(self._run, include_app)
            return self.status()

    def descriptors(self, include_app):
        items = []

        def add(category, name, path, **metadata):
            path = Path(path).absolute()
            items.append(
                {
                    "id": hashlib.sha256((category + str(path)).encode()).hexdigest()[:24],
                    "category": category,
                    "name": name,
                    "path": str(path),
                    "size_bytes": 0,
                    "disk_bytes": 0,
                    "file_count": 0,
                    "shared_bytes": 0,
                    "missing": not path.exists(),
                    **metadata,
                }
            )

        for kind, category in [("model", "Image models"), ("text_model", "Text models")]:
            for item in self.store.list(kind):
                from servus.modules.models.gguf import weight_paths

                add(
                    category,
                    item["name"],
                    item["path"],
                    model_id=item["id"],
                    family=item.get("family"),
                    declared_bytes=item.get("size_bytes"),
                    source=item.get("source"),
                    weight_paths=[str(p) for p in weight_paths(item)]
                    if item.get("backend") == "llama.cpp"
                    else None,
                )
        projects = {p["id"]: p for p in self.store.list("project")}
        for item in self.store.list("output"):
            project = projects.get(item["project_id"])
            if project:
                settings = item.get("settings", {})
                add(
                    "Generated images",
                    item["filename"],
                    Path(project["folder"]) / "outputs" / item["filename"],
                    project_id=project["id"],
                    project_name=project["name"],
                    width=settings.get("width"),
                    height=settings.get("height"),
                    created_at=item.get("created_at"),
                    output_id=item["id"],
                )
        for kind, category in [("dataset", "Datasets"), ("training", "Training"), ("chat", "Chats")]:
            for item in self.store.list(kind):
                if item.get("folder"):
                    add(
                        category,
                        item.get("name", item.get("title", item["id"])),
                        item["folder"],
                        project_id=item.get("project_id"),
                    )
        data = self.store.settings.data_dir
        for directory, category in [
            ("extensions", "Extensions"),
            ("automations", "Workflows"),
            ("profiles", "Profiles"),
            ("benchmarks", "Benchmarks"),
            ("upgrade-backups", "Upgrade backups"),
        ]:
            if (data / directory).exists():
                add(category, directory.title(), data / directory)
        for project in projects.values():
            add(
                "Project files",
                project["name"],
                project["folder"],
                project_id=project["id"],
                archived=project.get("archived", False),
            )
        add("App data & downloads", "Other app data / partial downloads", data)
        if include_app:
            from huggingface_hub.constants import HF_HUB_CACHE, HF_XET_CACHE

            workspace = APPLICATION_ROOT
            for directory, category in [
                (".venv", "Python runtime"),
                ("frontend/node_modules", "UI dependencies"),
                ("artifacts", "Development artifacts"),
            ]:
                if (workspace / directory).exists():
                    add(category, category, workspace / directory)
            for directory in ["src", "frontend/src", "frontend/public", "docs", "scripts", "tests", ".git"]:
                if (workspace / directory).exists():
                    add("Application source", directory, workspace / directory)
            add("Application source", "Other application files", workspace)
            for name, directory in [
                ("Hugging Face Hub cache", HF_HUB_CACHE),
                ("Hugging Face Xet cache", HF_XET_CACHE),
            ]:
                if Path(directory).exists():
                    add("Shared Hugging Face caches", name, directory)
        return items

    def scan(self, include_app=False):
        items = self.descriptors(include_app)
        # Most specific registered path owns a file. A model nested in a project is charged to models.
        ordered = sorted(
            items, key=lambda x: (-len(Path(x["path"]).parts), "models" not in x["category"].lower())
        )
        directories, physical = set(), {}
        warnings = []
        allocation_unknown = 0
        scanned = 0
        for row in ordered:
            root = Path(row["path"])
            stack = [Path(p) for p in row["weight_paths"]] if row.get("weight_paths") else [root]
            while stack and not self.stop.is_set():
                path = stack.pop()
                try:
                    if linked(path):
                        if len(warnings) < 100:
                            warnings.append(f"Skipped linked path: {path}")
                        continue
                    if path.is_dir():
                        key = os.path.normcase(str(path))
                        if key in directories:
                            continue
                        directories.add(key)
                        with os.scandir(path) as entries:
                            stack.extend(Path(entry.path) for entry in entries)
                        continue
                    stat = path.stat()
                    # Distinguish aliases while de-duplicating files and hard links across all roots.
                    key = (stat.st_dev, stat.st_ino) if stat.st_ino else os.path.normcase(str(path))
                    if key in physical:
                        if physical[key] != row["id"]:
                            row["shared_bytes"] += stat.st_size
                        continue
                    physical[key] = row["id"]
                    row["size_bytes"] += stat.st_size
                    disk_bytes = allocated(path, stat)
                    if disk_bytes is None:
                        allocation_unknown += 1
                    row["disk_bytes"] += disk_bytes if disk_bytes is not None else stat.st_size
                    row["file_count"] += 1
                    scanned += 1
                    if scanned % 250 == 0:
                        with self.lock:
                            self.state["files_scanned"] = scanned
                except OSError:
                    if len(warnings) < 100:
                        warnings.append(f"Could not read: {path}")
        categories = defaultdict(lambda: {"size_bytes": 0, "disk_bytes": 0, "file_count": 0})
        for item in items:
            for field in ["size_bytes", "disk_bytes", "file_count"]:
                categories[item["category"]][field] += item[field]
        result = {
            "scanned_at": now(),
            "include_app": include_app,
            "rows": sorted(items, key=lambda i: i["size_bytes"], reverse=True),
            "categories": [{"name": k, **v} for k, v in categories.items()],
            "warnings": warnings,
            "size_bytes": sum(i["size_bytes"] for i in items),
            "disk_bytes": sum(i["disk_bytes"] for i in items),
            "file_count": scanned,
            "allocation_estimated_files": allocation_unknown,
            "scope": "Registered models, projects and Servus data."
            + (
                " Includes application/development files and shared Hugging Face caches, which may also serve other apps."
                if include_app
                else ""
            )
            + " Links are skipped; files are counted once. Project rows exclude separately listed contents.",
        }
        return result

    def _run(self, include_app):
        try:
            result = self.scan(include_app)
            if self.stop.is_set():
                return
            stamp = {k: v for k, v in result.items() if k not in {"rows", "warnings", "scope"}}
            stamp["id"] = uid()
            self.store.put("storage_snapshot", stamp)
            old = self.store.list("storage_snapshot")[120:]
            self.store.remove_records([("storage_snapshot", s["id"]) for s in old])
            with self.lock:
                self.state.update(status="ready", snapshot=result, files_scanned=result["file_count"])
        except Exception:
            with self.lock:
                self.state.update(
                    status="failed",
                    error="Storage scan failed. Some files may have moved; refresh to try again.",
                )

    def item(self, item_id):
        snapshot = self.status().get("snapshot")
        item = next((r for r in (snapshot or {}).get("rows", []) if r["id"] == item_id), None)
        if not item:
            raise UserError("Refresh storage before opening this item.")
        return item

    def usage(self):
        outputs, jobs, chats = (self.store.list(k) for k in ("output", "job", "chat"))
        daily = {
            str((datetime.now(UTC) - timedelta(days=i)).date()): {"images": 0, "replies": 0, "tokens": 0}
            for i in reversed(range(30))
        }
        models = defaultdict(lambda: {"images": 0, "replies": 0, "output_tokens": 0, "seconds": 0})
        dimensions = Counter()
        for output in outputs:
            settings = output.get("settings", {})
            dimensions[f"{settings.get('width', '?')} × {settings.get('height', '?')}"] += 1
            key = output.get("request", {}).get("model_id", output.get("model_name", "Unknown"))
            models[key]["images"] += 1
            models[key]["seconds"] += output.get("seconds", 0)
            day = output.get("created_at", "")[:10]
            if day in daily:
                daily[day]["images"] += 1
        replies, input_tokens, output_tokens, measured = 0, 0, 0, 0
        for chat in chats:
            for message in chat.get("messages", []):
                if message.get("role") != "assistant" or message.get("status") != "completed":
                    continue
                replies += 1
                measured += int("output_tokens" in message)
                input_tokens += message.get("input_tokens", 0)
                output_tokens += message.get("output_tokens", 0)
                row = models[message.get("model_id", "Unknown")]
                row["replies"] += 1
                row["output_tokens"] += message.get("output_tokens", 0)
                day = message.get("created_at", "")[:10]
                if day in daily:
                    daily[day]["replies"] += 1
                    daily[day]["tokens"] += message.get("output_tokens", 0)
        names = {m["id"]: m["name"] for k in ["model", "text_model"] for m in self.store.list(k)}
        return {
            "images": len(outputs),
            "chats": len(chats),
            "replies": replies,
            "input_tokens": input_tokens,
            "output_tokens": output_tokens,
            "measured_replies": measured,
            "jobs": dict(Counter(j["status"] for j in jobs)),
            "training_runs": len(self.store.list("training")),
            "workflow_runs": len(self.store.list("automation_run")),
            "daily": [{"date": k, **v} for k, v in daily.items()],
            "models": [{"id": k, "name": names.get(k, k), **v} for k, v in models.items()],
            "dimensions": [{"name": k, "count": v} for k, v in dimensions.items()],
            "note": "Recorded local activity, including archives. Tokens cover replies with recorded counts; historical assistant decisions may lack token counts. Image seconds exclude model loading. Deleted records are not retained in these totals.",
        }

    def open_item(self, item_id):
        from servus.infrastructure.desktop.paths import open_folder

        path = Path(self.item(item_id)["path"])
        if not path.exists():
            raise UserError("This item has moved or is unavailable.")
        open_folder(path if path.is_dir() else path.parent)
        return {"message": "Folder opened"}
