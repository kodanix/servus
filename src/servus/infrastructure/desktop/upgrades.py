"""Snapshot a desktop catalogue before new-version migrations; never touch weights."""

import json
import re
import sqlite3
from datetime import UTC, datetime

from servus.core.config import UserError
from servus.infrastructure.filesystem.atomic import write_json


def version_tuple(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d+\.\d+\.\d+", value):
        raise UserError(
            "Cannot read the desktop data version. Restore the application-version.json file from backup."
        )
    return tuple(int(part) for part in value.split("."))


def prepare_upgrade(settings, version):
    if not settings.desktop:
        return
    marker = settings.data_dir / "application-version.json"
    previous = None
    if marker.exists():
        try:
            previous = json.loads(marker.read_text(encoding="utf-8"))["version"]
        except (ValueError, KeyError, TypeError) as exc:
            raise UserError(
                "Cannot read the installed data version. Open diagnostics before reinstalling."
            ) from exc
        if version_tuple(previous) > version_tuple(version):
            raise UserError(
                f"This workspace was opened by Servus {previous}. Install that version or newer; downgrades cannot modify it."
            )
    database = settings.data_dir / "library.sqlite3"
    if previous != version and database.is_file():
        stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%S%fZ")
        destination = settings.data_dir / "backups" / f"before-{version}-{stamp}"
        destination.mkdir(parents=True)
        with sqlite3.connect(database.as_uri() + "?mode=ro", uri=True) as source:
            with sqlite3.connect(destination / "catalogue.sqlite3") as target:
                source.backup(target)
        write_json(
            destination / "snapshot.json",
            {
                "from_version": previous,
                "to_version": version,
                "created_at": stamp,
                "scope": "SQLite catalogue; project/model files are preserved in place",
            },
        )
    write_json(marker, {"version": version})
