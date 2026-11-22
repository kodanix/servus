"""Project-owned dataset copies. Source images and captions are never edited."""

import hashlib
import shutil
import warnings
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError

from servus.core.config import UserError
from servus.core.identity import now, uid

EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".bmp"}
MAX_IMAGES = 200


class Datasets:
    def __init__(self, store):
        self.store = store

    def create(self, request):
        project = self.store.get("project", request.project_id)
        if project.get("archived"):
            raise UserError("Restore this project before adding training images.")
        source = Path(request.path).expanduser().resolve()
        if not source.is_dir():
            raise UserError("Choose an existing folder of images.")
        # Non-recursive and bounded: never silently traverse a whole disk.
        paths = []
        for path in source.iterdir():
            if path.suffix.lower() in EXTENSIONS and path.is_file():
                paths.append(path)
                if len(paths) > MAX_IMAGES:
                    raise UserError("Use a folder with at most 200 images. Subfolders are not included.")
        if not paths:
            raise UserError("No PNG, JPG, WebP or BMP images were found in that folder.")
        total = sum(path.stat().st_size for path in paths)
        if total > 2 * 1024**3:
            raise UserError("Keep a training dataset below 2 GB.")
        if shutil.disk_usage(Path(project["folder"])).free < total + 512 * 1024**2:
            raise UserError("Not enough space to copy this dataset into the project.")
        dataset_id = uid()
        folder = Path(project["folder"]) / "training" / "datasets" / dataset_id
        images = folder / "images"
        thumbs = folder / "thumbnails"
        images.mkdir(parents=True)
        thumbs.mkdir()
        items, rejected = [], []
        for path in sorted(paths, key=lambda p: p.name.lower()):
            try:
                if path.stat().st_size > 50 * 1024**2:
                    raise ValueError("File exceeds 50 MB")
                with warnings.catch_warnings():
                    warnings.simplefilter("error", Image.DecompressionBombWarning)
                    with Image.open(path) as original:
                        if original.width * original.height > 30_000_000:
                            raise ValueError("Image exceeds 30 megapixels")
                        image = ImageOps.exif_transpose(original).convert("RGB")
                        width, height = image.size
                        if min(width, height) < 64:
                            raise ValueError("Image is smaller than 64 pixels")
                        item_id = uid()
                        filename = item_id + path.suffix.lower()
                        shutil.copy2(path, images / filename)
                        image.thumbnail((240, 240))
                        image.save(thumbs / f"{item_id}.jpg", quality=85)
                caption_path = path.with_suffix(".txt")
                caption = request.default_caption.strip()
                if caption_path.is_file() and caption_path.stat().st_size <= 8000:
                    caption = caption_path.read_text(encoding="utf-8-sig").strip()[:1000] or caption
                items.append(
                    {
                        "id": item_id,
                        "filename": filename,
                        "original_name": path.name,
                        "width": width,
                        "height": height,
                        "caption": caption,
                        "sha256": hashlib.sha256((images / filename).read_bytes()).hexdigest(),
                    }
                )
            except (
                OSError,
                ValueError,
                UnicodeError,
                UnidentifiedImageError,
                Image.DecompressionBombError,
                Image.DecompressionBombWarning,
            ) as exc:
                rejected.append({"name": path.name, "reason": str(exc)[:180]})
        if not items:
            raise UserError(
                "None of these images could be read. Use images between 64 pixels and 30 megapixels."
            )
        record = {
            "id": dataset_id,
            "project_id": project["id"],
            "name": request.name,
            "folder": str(folder),
            "source": str(source),
            "items": items,
            "rejected": rejected,
            "created_at": now(),
            "schema_version": 1,
        }
        return self.store.persist("dataset", record, folder / "dataset.json")

    def captions(self, dataset_id, changes):
        with self.store.lock:
            dataset = self.store.get("dataset", dataset_id)
            known = {item["id"] for item in dataset["items"]}
            if not changes.keys() <= known:
                raise UserError("One of these images no longer belongs to this dataset.")
            for item in dataset["items"]:
                if item["id"] in changes:
                    item["caption"] = changes[item["id"]]
            return self.store.persist("dataset", dataset, Path(dataset["folder"]) / "dataset.json")

    def image_path(self, dataset_id, item_id, thumbnail=False):
        dataset = self.store.get("dataset", dataset_id)
        item = next((item for item in dataset["items"] if item["id"] == item_id), None)
        if item is None:
            raise UserError("That dataset image could not be found.")
        folder = (Path(dataset["folder"]) / ("thumbnails" if thumbnail else "images")).resolve()
        path = (folder / (f"{item_id}.jpg" if thumbnail else item["filename"])).resolve()
        if path.parent != folder or not path.is_file():
            raise UserError("This dataset image has moved.")
        return path
