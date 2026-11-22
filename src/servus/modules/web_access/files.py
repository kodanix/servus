"""Project-owned, durable downloads with no overwrite or automatic execution."""

import hashlib
import json
import os
import re
import shutil
import time
from pathlib import Path
from urllib.parse import unquote, urlsplit

from servus.core.config import UserError
from servus.core.identity import now, uid
from servus.modules.workspace.paths import digest, regular


def child_folder(root, name):
    root = Path(root)
    if not regular(root) or root.resolve() != root.absolute():
        raise UserError("Use a regular workspace folder without linked paths.")
    folder = root / name
    if folder.exists() and not regular(folder):
        raise UserError("This folder is linked. Choose a regular folder.")
    folder.mkdir(exist_ok=True)
    return folder


class ProjectFiles:
    def __init__(self, store, jobs, client):
        self.store, self.jobs, self.client = store, jobs, client
        jobs.retry_handlers["web-download"] = lambda payload, token: self.start(**payload["request"])

    def list(self, project_id):
        records = sorted(
            [r for r in self.store.list("project_file") if r["project_id"] == project_id],
            key=lambda r: r["created_at"],
            reverse=True,
        )[:200]
        for record in records:
            if record.get("job_id"):
                try:
                    job = self.store.get("job", record["job_id"])
                    record["job"] = {k: job.get(k) for k in ("id", "status", "progress", "message")}
                except UserError:
                    pass
        return records

    def folder(self, project_id):
        project = self.store.get("project", project_id)
        if project.get("archived"):
            raise UserError("Restore this project before downloading files into it.")
        root = Path(project["folder"])
        marker = root / "project.json"
        if (
            not marker.is_file()
            or not regular(marker)
            or json.loads(marker.read_text(encoding="utf-8")).get("id") != project_id
        ):
            raise UserError("The project folder could not be verified.")
        return child_folder(root, "downloads")

    def start(self, url, project_id, filename=None, max_bytes=512 * 1024**2):
        url = self.client.proxy.policy.validate(url)
        folder = self.folder(project_id)
        proposed = filename or unquote(Path(urlsplit(url).path).name) or "download.bin"
        if filename and (
            Path(filename).name != filename or any(c in filename for c in "/\\:") or filename in {".", ".."}
        ):
            raise UserError("Use a filename, not a folder or path.")
        name = re.sub(r"[^\w .()-]", "_", proposed).strip(" .")[:120] or "download.bin"
        identity = uid()
        record = {
            "id": identity,
            "project_id": project_id,
            "name": name,
            "url": url,
            "path": str(folder / f"{identity[:10]}-{name}"),
            "status": "queued",
            "size_bytes": 0,
            "sha256": None,
            "created_at": now(),
        }
        self.store.put("project_file", record)
        request = {"url": url, "project_id": project_id, "filename": name, "max_bytes": max_bytes}
        try:
            job = self.jobs.submit(
                "web-download",
                "Downloading " + name,
                lambda context: self.download(record, max_bytes, context),
                project_id,
                payload={"request": request},
                lane="download",
            )
        except Exception:
            record["status"] = "failed"
            self.store.put("project_file", record)
            raise
        # Store the job ID without replacing a concurrently completed file record.
        with self.store.lock:
            current = self.store.get("project_file", identity)
            self.store.put("project_file", {**current, "job_id": job["id"]})
        return job

    def download(self, record, limit, context):
        folder = self.folder(record["project_id"])
        target = Path(record["path"])
        partial = folder / (record["id"] + ".part")
        if target.exists():
            raise UserError("The destination already exists; start a new download.")
        try:
            record.update(status="downloading", job_id=context.record["id"])
            self.store.put("project_file", record)
            context.update(1, "Connecting to website")
            with self.client.response(record["url"]) as (url, response):
                total = int(response.headers.get("content-length", "0"))
                if total > limit or shutil.disk_usage(folder).free < max(total, 1024**2) + 128 * 1024**2:
                    raise UserError("This download exceeds the file limit or available disk space.")
                checksum = hashlib.sha256()
                size = 0
                started = last_update = time.monotonic()
                with partial.open("xb") as output:
                    for chunk in response.iter_bytes(256 * 1024):
                        context.check()
                        size += len(chunk)
                        if size > limit or time.monotonic() - started > 1800:
                            raise UserError("Download exceeded its size or 30-minute time limit.")
                        if shutil.disk_usage(folder).free < len(chunk) + 128 * 1024**2:
                            raise UserError("The drive is running out of space. Partial download removed.")
                        output.write(chunk)
                        checksum.update(chunk)
                        if time.monotonic() - last_update > 0.3:
                            context.update(
                                min(95, 100 * size / total) if total else 10, f"Downloaded {size:,} bytes"
                            )
                            last_update = time.monotonic()
                    output.flush()
                    os.fsync(output.fileno())
                context.check()
                if total and size != total:
                    raise UserError("The download ended before all bytes arrived.")
                record.update(
                    status="committing",
                    size_bytes=size,
                    sha256=checksum.hexdigest(),
                    final_url=url,
                    content_type=response.headers.get("content-type", "application/octet-stream"),
                )
                self.store.put("project_file", record)
                os.replace(partial, target)
                return self.finish(record)
        except BaseException:
            if record["status"] != "committing":
                record["status"] = "failed"
                self.store.put("project_file", record)
            raise
        finally:
            partial.unlink(missing_ok=True)

    def finish(self, record):
        completed = {
            **record,
            "status": "completed",
            "finished_at": now(),
            "download_url": f"/api/web/files/{record['id']}/content",
        }
        self.store.persist(
            "project_file",
            completed,
            Path(record["path"]).with_suffix(Path(record["path"]).suffix + ".servus.json"),
        )
        return completed

    def recover(self):
        for record in self.store.list("project_file"):
            if record["status"] not in {"queued", "downloading", "committing"}:
                continue
            try:
                folder = self.folder(record["project_id"])
                target = Path(record["path"])
                if target.parent != folder or (target.exists() and not regular(target)):
                    raise UserError("Invalid saved download path.")
                if (
                    record["status"] == "committing"
                    and target.is_file()
                    and digest(target) == record["sha256"]
                ):
                    self.finish(record)
                    continue
                (folder / (record["id"] + ".part")).unlink(missing_ok=True)
            except (UserError, OSError, ValueError):
                pass
            record["status"] = "failed"
            self.store.put("project_file", record)

    def get_path(self, identity):
        record = self.store.get("project_file", identity)
        project = self.store.get("project", record["project_id"])
        path = Path(record["path"])
        expected = Path(project["folder"]) / "downloads"
        if (
            record["status"] != "completed"
            or path.parent != expected
            or not path.is_file()
            or not regular(path)
            or path.resolve() != path.absolute()
        ):
            raise UserError("This saved download is unavailable.")
        return record, path
