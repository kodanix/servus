import hashlib
import os
import shutil
from pathlib import Path

from servus.core.config import UserError
from servus.core.identity import now, uid
from servus.modules.workspace.paths import digest, files_under, new_destination, rebase, regular


class LibraryRelocation:
    def __init__(self, workspace):
        self.workspace = workspace

    def move_preview(self, destination):
        if not all(regular(root) for root in (self.workspace.library.root, self.workspace.text_models.root)):
            raise UserError("Linked model roots cannot be moved. Use regular folders.")
        target = new_destination(destination, self.workspace.protected())
        roots = [
            (self.workspace.library.root.resolve(), target / "images"),
            (self.workspace.text_models.root.resolve(), target / "text"),
        ]
        files = [(p, new / p.relative_to(old)) for old, new in roots for p in files_under(old)]
        size = sum(p.stat().st_size for p, _ in files)
        return {
            "destination": str(target),
            "bytes": size,
            "file_count": len(files),
            "free_bytes": shutil.disk_usage(target.parent).free,
            "sources": [str(old) for old, _ in roots],
            "note": "Managed models are copied and verified before switching. External imports stay in place. Old copies remain until you confirm their deletion.",
        }

    def move(self, destination):
        target = new_destination(destination, self.workspace.protected())

        def work(context):
            preview = self.move_preview(str(target))
            if preview["free_bytes"] < preview["bytes"] + 64 * 1024**2:
                raise UserError("Not enough space for the model library and working room.")
            roots = [
                (self.workspace.library.root.resolve(), target / "images"),
                (self.workspace.text_models.root.resolve(), target / "text"),
            ]
            target.mkdir()
            copied = []
            for old, new in roots:
                new.mkdir()
                for source in files_under(old):
                    context.update(90 * len(copied) / max(preview["file_count"], 1), "Copying " + source.name)
                    dest = new / source.relative_to(old)
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    checksum = hashlib.sha256()
                    with source.open("rb") as reader, dest.open("xb") as writer:
                        while chunk := reader.read(4 * 1024 * 1024):
                            context.check()
                            writer.write(chunk)
                            checksum.update(chunk)
                    expected = checksum.hexdigest()
                    if digest(dest, context) != expected or digest(source, context) != expected:
                        raise UserError("Model verification failed. Original files and paths are unchanged.")
                    copied.append({"source": str(source), "target": str(dest), "sha256": expected})
            context.update(97, "Switching verified library paths")
            move = {
                "id": uid(),
                "created_at": now(),
                "path": str(target),
                "files": copied,
                "sources": preview["sources"],
                "status": "copied",
                "bytes": preview["bytes"],
            }
            entries = []
            for kind in ("model", "text_model"):
                entries.extend((kind, rebase(r, roots), None) for r in self.workspace.store.list(kind))
            entries += [
                (
                    "settings",
                    {
                        "id": "storage",
                        "image_root": str(target / "images"),
                        "text_root": str(target / "text"),
                    },
                    None,
                ),
                ("library_move", move, None),
            ]
            self.workspace.store.persist_many(entries)
            self.workspace.library.root, self.workspace.text_models.root = target / "images", target / "text"
            return {"move_id": move["id"], "path": str(target)}

        return self.workspace.start("move-library", "Moving model library", work)

    def delete_old(self, move_id, confirmation):
        move = self.workspace.store.get("library_move", move_id)
        if confirmation != "DELETE OLD COPIES":
            raise UserError("Type DELETE OLD COPIES to permanently remove the verified originals.")

        def work(context):
            current_roots = [self.workspace.library.root.resolve(), self.workspace.text_models.root.resolve()]
            if any(Path(p).exists() and not regular(Path(p)) for p in move["sources"]):
                raise UserError("An original folder is now a link. Cleanup stopped.")
            roots = [Path(p).resolve() for p in move["sources"]]
            if any(
                root == active or active.is_relative_to(root) or root.is_relative_to(active)
                for root in roots
                for active in current_roots
            ):
                raise UserError("An old location is in use again. Its files cannot be removed.")
            for item in move["files"]:
                source, target = Path(item["source"]), Path(item["target"])
                if not any(source.resolve().is_relative_to(r) for r in roots):
                    raise UserError("The cleanup manifest has an invalid source path.")
                if source.exists() and (not regular(source) or digest(source, context) != item["sha256"]):
                    raise UserError(
                        "An original file changed. Cleanup stopped; inspect it before removing it."
                    )
                if not target.exists() or not regular(target) or digest(target, context) != item["sha256"]:
                    raise UserError("A replacement is missing or changed. Original files were preserved.")
            for index, item in enumerate(move["files"]):
                context.update(100 * index / max(len(move["files"]), 1), "Removing verified old copy")
                source = Path(item["source"])
                if source.exists():
                    if (
                        not regular(source)
                        or not any(source.resolve().is_relative_to(r) for r in roots)
                        or digest(source, context) != item["sha256"]
                    ):
                        raise UserError("An original changed during cleanup. Remaining files are kept.")
                    source.unlink()
            for root in roots:
                for directory, _, _ in os.walk(root, topdown=False, followlinks=False):
                    try:
                        Path(directory).rmdir()
                    except OSError:
                        pass
            move["status"] = "cleaned"
            self.workspace.store.put("library_move", move)
            return {"move_id": move_id, "path": move["path"]}

        return self.workspace.start("move-library", "Removing verified old model copies", work)
