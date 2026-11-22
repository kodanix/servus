"""Small capability contracts used at application/infrastructure boundaries."""

from __future__ import annotations

from collections.abc import Callable, Iterable
from contextlib import AbstractContextManager
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal, Protocol

from servus.core.config import Settings

Record = dict[str, Any]


class Catalogue(Protocol):
    settings: Settings
    lock: AbstractContextManager

    def transaction(self, *, flush: bool = False) -> AbstractContextManager: ...
    def get(self, kind: str, record_id: str) -> Record: ...
    def list(self, kind: str) -> list[Record]: ...
    def put(self, kind: str, record: Record) -> Record: ...
    def persist(self, kind: str, record: Record, path: Path | None) -> Record: ...
    def persist_many(self, entries, moves=(), *, documents=(), delete_files=(), remove=(), flush=True): ...
    def persist_documents(self, kind: str, record: Record, documents) -> Record: ...
    def flush_files(self) -> None: ...
    def remove_records(self, records: Iterable[tuple[str, str]]) -> None: ...
    def snapshot(self) -> list[Record]: ...


class TaskContext(Protocol):
    record: Record

    def check(self) -> None: ...
    def update(self, progress: float, message: str, **changes: Any) -> None: ...


class JobScheduler(Protocol):
    lock: AbstractContextManager

    def submit(
        self, kind: str, title: str, work: Callable, project_id: str | None = None, *, payload=None, lane=None
    ) -> Record: ...


class ImageEngine(Protocol):
    def generate(self, project_id: str, request: Any, context: TaskContext) -> Record: ...
    def unload(self) -> None: ...


class ModelDownloader(Protocol):
    def download(
        self,
        repo: str,
        revision: str,
        files: list[str],
        sizes: dict[str, int],
        target: Path,
        token: str | None,
        context: TaskContext,
        start: float = 2,
        span: float = 90,
    ) -> None: ...


@dataclass(frozen=True)
class FileDeletion:
    """An exact file and the application-owned scope permitting its deletion."""

    path: Path
    scope: Literal["image-output", "profile", "agent", "chat-folder"] = "image-output"
