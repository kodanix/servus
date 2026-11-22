import hashlib
import re
import shutil
import zipfile
from pathlib import Path, PurePosixPath

from servus.core.config import Settings, UserError
from servus.core.identity import uid
from servus.infrastructure.desktop.launchers import restored_launchers
from servus.infrastructure.filesystem.atomic import write_json
from servus.infrastructure.persistence.store import Store
from servus.modules.workspace.paths import new_destination, rebase
from servus.modules.workspace.portability import mirror_documents, restored_record


class Restore:
    def __init__(self, workspace):
        self.workspace = workspace

    def restore(self, source, destination):
        target = new_destination(destination, self.workspace.protected())

        def work(context):
            path, manifest = self.workspace.backups.inspect_backup(source)
            total = sum(f["bytes"] for f in manifest["files"])
            if shutil.disk_usage(target.parent).free < total + 64 * 1024**2:
                raise UserError("Not enough disk space to restore this backup.")
            stage = target.with_name(target.name + ".restoring-" + uid()[:8])
            stage.mkdir()
            mappings = [
                (manifest["data_source"], target / "data"),
                (manifest["projects_source"], target / "projects"),
            ]
            for root in manifest["roots"]:
                prefix = PurePosixPath(root["prefix"])
                if prefix.is_absolute() or ".." in prefix.parts or ":" in str(prefix) or "\\" in str(prefix):
                    raise UserError("The backup root mapping is invalid.")
                mappings.append((root["source"], target / str(prefix)))
            try:
                with zipfile.ZipFile(path) as archive:
                    for index, item in enumerate(manifest["files"]):
                        if item['name'].casefold() in {'data/library.sqlite3', 'data/library.sqlite3-wal', 'data/library.sqlite3-shm'}:
                            raise UserError('A portable backup cannot supply a live catalogue database. Restore its verified JSON records instead.')
                        context.update(
                            85 * index / max(len(manifest["files"]), 1), "Restoring " + item["name"]
                        )
                        output = stage / item["name"]
                        if not output.resolve().is_relative_to(stage.resolve()):
                            raise UserError("The backup contains an invalid path.")
                        output.parent.mkdir(parents=True, exist_ok=True)
                        checksum = hashlib.sha256()
                        with archive.open(item["name"]) as reader, output.open("xb") as writer:
                            while chunk := reader.read(4 * 1024 * 1024):
                                context.check()
                                writer.write(chunk)
                                checksum.update(chunk)
                        if checksum.hexdigest() != item["sha256"]:
                            raise UserError(
                                "A restored file failed its checksum. The live workspace was not changed."
                            )
                context.update(90, "Rebuilding catalogue and portable paths")
                settings = Settings(data_dir=stage / "data", projects_dir=stage / "projects")
                settings.prepare()
                restored = Store(settings)
                owner_id = uid()
                definitions = []
                try:
                    for entry in manifest["records"]:
                        record = restored_record(entry["kind"], rebase(entry["record"], mappings), owner_id)
                        if record is None:
                            continue
                        if not re.fullmatch(r"[A-Za-z0-9_.-]{1,200}", str(record.get("id", ""))) or record[
                            "id"
                        ] in {".", ".."}:
                            raise UserError("A backup record contains an invalid identifier.")
                        if entry["kind"] in {
                            "project",
                            "chat",
                            "dataset",
                            "training",
                            "automation_run",
                            "sandbox",
                            "sandbox_run",
                            "agent_run",
                            "document",
                            "repository",
                        }:
                            folder = Path(record.get("folder", ""))
                            if record.get("folder") and not folder.resolve().is_relative_to(target):
                                raise UserError("A restored record points outside the new workspace.")
                        restored.put(entry["kind"], record)
                        definitions.append((entry["kind"], record))
                    restored.put("settings", {"id": "sandbox-owner", "owner_id": owner_id})
                    if manifest["include_models"]:
                        restored.put(
                            "settings",
                            {
                                "id": "storage",
                                "image_root": str(target / "models/images"),
                                "text_root": str(target / "models/text"),
                            },
                        )
                    else:
                        # Lightweight backups reference existing weights; they do not move them.
                        for entry in manifest["records"]:
                            if entry["kind"] in {"model", "text_model"}:
                                record = restored.get(entry["kind"], entry["record"]["id"])
                                for key in ("path", "config_path"):
                                    if entry["record"].get(key):
                                        original = entry["record"][key]
                                        # Trained weights inside backed-up projects are included.
                                        included = any(
                                            str(original).startswith(r["source"]) for r in manifest["roots"]
                                        )
                                        record[key] = rebase(original, mappings) if included else original
                                restored.put(entry["kind"], record)
                        original_storage = next(
                            (
                                e["record"]
                                for e in manifest["records"]
                                if e["kind"] == "settings" and e["record"]["id"] == "storage"
                            ),
                            None,
                        )
                        if original_storage:
                            restored.put("settings", original_storage)
                finally:
                    restored.close()
                # Rewrite known declarative files after rebasing so disk and catalogue agree.
                index = {(kind, record["id"]): record for kind, record in definitions}
                for kind, record in definitions:
                    for destination, content in mirror_documents(kind, record, target, index):
                        if not destination.resolve().is_relative_to(target):
                            raise UserError("A restored definition points outside the new workspace.")
                        write_json(stage / destination.relative_to(target), content)
                message = restored_launchers(stage)
                context.check()
                stage.rename(target)
                return {
                    "path": str(target),
                    "message": message,
                    "include_models": manifest["include_models"],
                }
            except BaseException:
                # Keep partial extraction for inspection; no existing destination is overwritten.
                raise

        return self.workspace.start("restore", "Restoring backup to a new workspace", work)
