from pathlib import Path

import pytest

from servus.infrastructure.filesystem.atomic import write_text


def locked_error():
    error = PermissionError("Temporary Windows sharing violation")
    error.winerror = 32
    return error


def test_atomic_write_retries_windows_lock_without_truncating(tmp_path, monkeypatch):
    destination = tmp_path / "record.json"
    destination.write_text("old complete document")
    original, attempts = Path.replace, []

    def replace(source, target):
        attempts.append(1)
        assert destination.read_text() == "old complete document"
        if len(attempts) < 3:
            raise locked_error()
        return original(source, target)

    monkeypatch.setattr(Path, "replace", replace)
    monkeypatch.setattr("servus.infrastructure.filesystem.atomic.time.sleep", lambda _: None)
    write_text(destination, "new complete document")
    assert len(attempts) == 3
    assert destination.read_text() == "new complete document"
    assert not list(tmp_path.glob("*.tmp"))


def test_persistent_lock_keeps_original_and_surfaces_failure(tmp_path, monkeypatch):
    destination = tmp_path / "record.json"
    destination.write_text("keep me")
    attempts = []

    def replace(*args):
        attempts.append(1)
        raise locked_error()

    monkeypatch.setattr(Path, "replace", replace)
    monkeypatch.setattr("servus.infrastructure.filesystem.atomic.time.sleep", lambda _: None)
    with pytest.raises(PermissionError):
        write_text(destination, "new content")
    assert len(attempts) == 6 and destination.read_text() == "keep me"
    assert not list(tmp_path.glob("*.tmp"))
