"""Models that Servus names itself: one exact revision, every file with its size and checksum."""

import hashlib
import json
import shutil
from dataclasses import dataclass

from servus.core.config import UserError
from servus.infrastructure.filesystem.atomic import write_json


@dataclass(frozen=True)
class PinnedModel:
    title: str
    repo: str
    revision: str
    license: str
    folder_name: str
    files: dict[str, tuple[int, str]]

    @property
    def size(self):
        return sum(size for size, _ in self.files.values())

    def ready(self, folder):
        """Whether the complete, verified model is in this folder. Quick enough to ask often."""
        try:
            marker = json.loads((folder / "verified.json").read_text())
            return marker.get("revision") == self.revision and all(
                (folder / name).stat().st_size == size for name, (size, _) in self.files.items()
            )
        except (OSError, ValueError):
            return False

    def install(self, folder, downloader, context):
        """Download what is missing and verify everything. Runs inside a job."""
        folder.mkdir(parents=True, exist_ok=True)
        sizes = {name: size for name, (size, _) in self.files.items()}
        downloader.download(self.repo, self.revision, list(self.files), sizes, folder, False, context)
        context.update(95, "Verifying speech model")
        for name, (_, expected) in self.files.items():
            digest = hashlib.sha256()
            with (folder / name).open("rb") as source:
                while chunk := source.read(1024 * 1024):
                    context.check()
                    digest.update(chunk)
            if digest.hexdigest() != expected:
                (folder / name).unlink()
                raise UserError("A speech-model file failed verification. Retry setup to download it again.")
        context.check()
        write_json(
            folder / "verified.json",
            {"repo": self.repo, "revision": self.revision, "files": list(self.files)},
        )

    def remove(self, folder):
        # Without the marker the model no longer counts as there, even if a file is still in use.
        (folder / "verified.json").unlink(missing_ok=True)
        shutil.rmtree(folder, ignore_errors=True)
