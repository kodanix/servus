"""Atomic, fsynced text and JSON writes."""

import json
import os
import time
from pathlib import Path

from servus.core.identity import uid


def write_json(path: Path, value):
    write_text(path, json.dumps(value, indent=2, ensure_ascii=False))


def write_text(path: Path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + "." + uid() + ".tmp")
    try:
        with temporary.open("w", encoding="utf-8") as handle:
            handle.write(value)
            handle.flush()
            os.fsync(handle.fileno())
        for attempt in range(6):
            try:
                temporary.replace(path)
                break
            except PermissionError as exc:
                # Windows readers/indexers can briefly deny a rename. Keep the old
                # complete file and the durable intent; never fall back to truncation.
                if getattr(exc, "winerror", None) not in {5, 32, 33} or attempt == 5:
                    raise
                time.sleep(0.02 * 2**attempt)
    finally:
        temporary.unlink(missing_ok=True)
