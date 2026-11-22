import hashlib
import json
import shutil
import stat
import zipfile
from pathlib import Path, PurePosixPath

from servus.core.config import UserError
from servus.core.identity import now, uid
from servus.infrastructure.persistence.migrations import VERSION
from servus.modules.models.gguf import weight_paths
from servus.modules.workspace.paths import files_under, regular
from servus.modules.workspace.portability import portable_record


class Backups:
    def __init__(self, workspace):
        self.workspace = workspace

    def inventory(self, include_models):
        data = self.workspace.store.settings.data_dir
        roots = [
            (data / name, "data/" + name)
            for name in ("chats", "extensions", "profiles", "benchmarks", "automations", "agents")
            if (data / name).exists()
        ]
        roots += [
            (Path(p["folder"]), "projects/" + Path(p["folder"]).name)
            for p in self.workspace.store.list("project")
        ]
        if include_models:
            roots += [
                (self.workspace.library.root, "models/images"),
                (self.workspace.text_models.root, "models/text"),
            ]
            for kind in ("model", "text_model"):
                for record in self.workspace.store.list(kind):
                    if record.get("backend") == "llama.cpp":
                        for source in weight_paths(record):
                            source = source.resolve()
                            if not any(
                                source == r.resolve() or source.is_relative_to(r.resolve()) for r, _ in roots
                            ):
                                roots.append(
                                    (source, f"models/external/{record['id']}/weights/{source.name}")
                                )
                        continue
                    for key in ("path", "config_path"):
                        if record.get(key):
                            source = Path(record[key]).resolve()
                            if not any(
                                source == r.resolve() or source.is_relative_to(r.resolve()) for r, _ in roots
                            ):
                                roots.append((source, f"models/external/{record['id']}/{key}"))
        result = []
        mappings = []
        for root, prefix in roots:
            if root.exists() and not regular(root):
                raise UserError("A backup root is linked. Use a regular folder: " + str(root))
            root = root.resolve()
            if not root.exists():
                raise UserError(f"A backup source is missing: {root}")
            mappings.append({"source": str(root), "prefix": prefix, "file": root.is_file()})
            for file in files_under(root):
                member = prefix if root.is_file() else prefix + "/" + file.relative_to(root).as_posix()
                result.append((file, member))
        return result, mappings

    def backup(self, destination, include_models=False):
        parent = Path(destination).expanduser().resolve()
        if not parent.is_dir():
            raise UserError("Choose an existing folder for the backup.")
        if any(parent == p or parent.is_relative_to(p) for p in self.workspace.protected()):
            raise UserError("Save backups outside the live data, projects, and model folders.")

        def work(context):
            files, mappings = self.inventory(include_models)
            total = sum(p.stat().st_size for p, _ in files)
            if shutil.disk_usage(parent).free < total + 64 * 1024**2:
                raise UserError("There is not enough free space for this backup.")
            backup_id = uid()
            path = parent / f"servus-backup-{backup_id[:12]}.zip"
            partial = path.with_suffix(".zip.partial")
            with self.workspace.store.lock:
                self.workspace.store.flush_files()
                records = []
                for entry in self.workspace.store.snapshot():
                    if entry["kind"] in {"backup", "library_move", "storage_snapshot"}:
                        continue
                    record = portable_record(entry["kind"], entry["record"])
                    if record is not None:
                        records.append({"kind": entry["kind"], "record": record})
            manifest = {
                "format": "servus-backup",
                "version": 1,
                "catalogue_version": VERSION,
                "created_at": now(),
                "include_models": include_models,
                "data_source": str(self.workspace.store.settings.data_dir),
                "projects_source": str(self.workspace.store.settings.projects_dir),
                "roots": mappings,
                "records": records,
                "files": [],
            }
            try:
                with zipfile.ZipFile(
                    partial, "w", compression=zipfile.ZIP_STORED, allowZip64=True
                ) as archive:
                    for index, (source, member) in enumerate(files):
                        context.update(90 * index / max(len(files), 1), "Backing up " + source.name)
                        before = source.stat()
                        checksum = hashlib.sha256()
                        with (
                            source.open("rb") as reader,
                            archive.open(member, "w", force_zip64=True) as writer,
                        ):
                            while chunk := reader.read(4 * 1024 * 1024):
                                context.check()
                                writer.write(chunk)
                                checksum.update(chunk)
                        after = source.stat()
                        if (before.st_size, before.st_mtime_ns) != (after.st_size, after.st_mtime_ns):
                            raise UserError("A file changed during backup. Close its editor and try again.")
                        manifest["files"].append(
                            {"name": member, "bytes": after.st_size, "sha256": checksum.hexdigest()}
                        )
                    archive.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False))
                context.update(95, "Verifying backup manifest")
                with zipfile.ZipFile(partial) as archive:
                    if len(archive.infolist()) != len(files) + 1:
                        raise UserError("The backup did not contain all expected files.")
                    for item in manifest["files"]:
                        checksum = hashlib.sha256()
                        with archive.open(item["name"]) as reader:
                            while chunk := reader.read(4 * 1024 * 1024):
                                context.check()
                                checksum.update(chunk)
                        if checksum.hexdigest() != item["sha256"]:
                            raise UserError("Backup verification failed. The original files are unchanged.")
                partial.replace(path)
                record = {
                    "id": backup_id,
                    "path": str(path),
                    "created_at": now(),
                    "size_bytes": path.stat().st_size,
                    "include_models": include_models,
                    "file_count": len(files),
                }
                self.workspace.store.put("backup", record)
                return {"backup_id": backup_id, "path": str(path)}
            finally:
                partial.unlink(missing_ok=True)

        return self.workspace.start("backup", "Backing up workspace", work)

    def inspect_backup(self, source):
        path = Path(source).expanduser().resolve()
        if not path.is_file() or not regular(path):
            raise UserError("Choose a regular Servus backup ZIP file.")
        try:
            with zipfile.ZipFile(path) as archive:
                info = archive.getinfo("manifest.json")
                if info.file_size > 64 * 1024**2:
                    raise UserError("The backup manifest is too large.")
                manifest = json.loads(archive.read(info))
                if manifest.get("format") != "servus-backup" or manifest.get("version") != 1:
                    raise UserError("This is not a supported Servus backup.")
                if manifest.get("catalogue_version", 999) > VERSION:
                    raise UserError("Upgrade Servus before restoring this newer backup.")
                expected = {f["name"]: f for f in manifest["files"]}
                seen = set()
                for entry in archive.infolist():
                    parts = PurePosixPath(entry.filename).parts
                    if (
                        not parts
                        or entry.filename.startswith(("/", "\\"))
                        or "\\" in entry.filename
                        or any(p in {".", ".."} or ":" in p or p.rstrip(" .") != p for p in parts)
                        or stat.S_ISLNK(entry.external_attr >> 16)
                        or entry.filename.casefold() in seen
                    ):
                        raise UserError("The backup contains unsafe or duplicate paths.")
                    seen.add(entry.filename.casefold())
                    if entry.filename != "manifest.json" and (
                        entry.filename not in expected or entry.file_size != expected[entry.filename]["bytes"]
                    ):
                        raise UserError("The backup files do not match its manifest.")
                if len(seen) != len(expected) + 1:
                    raise UserError("The backup is incomplete.")
                return path, manifest
        except (zipfile.BadZipFile, KeyError, ValueError, TypeError) as exc:
            raise UserError("This backup is damaged or incomplete.") from exc
