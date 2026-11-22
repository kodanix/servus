"""SQLite catalogue with nested transactions and durable filesystem intents.

Feature repositories own record meaning. This adapter owns SQL, commit order and
replay. The outer transaction takes SQLite's writer lock before reading.
"""

import json
import sqlite3
import threading
from contextlib import contextmanager

from servus.core.config import Settings, UserError
from servus.core.ports import FileDeletion
from servus.infrastructure.persistence.changes import Changes
from servus.infrastructure.persistence.file_intents import replay, validate_delete
from servus.infrastructure.persistence.migrations import migrate


class Store:
    def __init__(self, settings: Settings, recover=True):
        self.settings = settings
        self.lock = threading.RLock()
        self.db = sqlite3.connect(settings.data_dir / "library.sqlite3", check_same_thread=False, timeout=30)
        self.db.execute("PRAGMA journal_mode=WAL")
        self._depth = 0
        self._rollback_only = False
        self.changes = Changes()
        self._pending_changes = set()
        migrate(self.db, settings.data_dir)
        if recover:
            self.flush_files()

    @contextmanager
    def transaction(self, *, flush=False):
        """Nest safely; only the outer scope commits or rolls back the batch."""
        with self.lock:
            outer = self._depth == 0
            if outer:
                self._rollback_only = False
                self._pending_changes.clear()
                self.db.execute("BEGIN IMMEDIATE")
            self._depth += 1
            try:
                yield self
            except BaseException:
                self._rollback_only = True
                self._depth -= 1
                if outer:
                    self.db.rollback()
                raise
            else:
                self._depth -= 1
                if outer:
                    if self._rollback_only:
                        self.db.rollback()
                        raise UserError("The transaction was cancelled after an earlier write failure.")
                    try:
                        self.db.commit()
                    except BaseException:
                        self.db.rollback()
                        raise
                    self.changes.publish(self._pending_changes)
                    self._pending_changes.clear()
                    if flush:
                        self.flush_files()

    def flush_files(self):
        """Replay committed exact-file intents; completed deletes are idempotent."""
        with self.transaction():
            replay(self.db, self.settings.data_dir)

    def persist(self, kind, record, path):
        return self.persist_many([(kind, record, path)])[0]

    def persist_documents(self, kind, record, documents):
        self.persist_many([(kind, record, None)], documents=documents)
        return record

    def persist_many(self, entries, moves=(), *, documents=(), delete_files=(), remove=(), flush=True):
        """Commit records and file intents before touching their mirrors.

        Deferred-cleanup callers use flush=False then explicitly replay after commit.
        """
        with self.lock:
            with self.transaction():
                for source, destination in moves:
                    self.db.execute(
                        "INSERT OR REPLACE INTO file_moves VALUES (?, ?)", (str(destination), str(source))
                    )
                for kind, record, path in entries:
                    body = json.dumps(record)
                    self.db.execute(
                        "INSERT OR REPLACE INTO records VALUES (?, ?, ?)", (kind, record["id"], body)
                    )
                    self._pending_changes.add((kind, record["id"]))
                    if path is not None:
                        self.db.execute("INSERT OR REPLACE INTO file_writes VALUES (?, ?)", (str(path), body))
                for path, content in documents:
                    self.db.execute(
                        "INSERT OR REPLACE INTO file_writes VALUES (?, ?)", (str(path), json.dumps(content))
                    )
                remove = list(remove)
                self.db.executemany("DELETE FROM records WHERE kind=? AND id=?", remove)
                self._pending_changes.update(remove)
                deletions = [
                    item if isinstance(item, FileDeletion) else FileDeletion(item) for item in delete_files
                ]
                for intent in deletions:
                    validate_delete(intent.path, intent.scope, self.settings.data_dir)
                self.db.executemany(
                    "INSERT OR REPLACE INTO file_deletes (path, scope) VALUES (?, ?)",
                    [(str(intent.path), intent.scope) for intent in deletions],
                )
            if flush and self._depth == 0:
                self.flush_files()
            return [record for _, record, _ in entries]

    def put(self, kind: str, record: dict):
        with self.transaction():
            self.db.execute(
                "INSERT OR REPLACE INTO records VALUES (?, ?, ?)", (kind, record["id"], json.dumps(record))
            )
            self._pending_changes.add((kind, record["id"]))
        return record

    def get(self, kind: str, record_id: str):
        with self.lock:
            row = self.db.execute(
                "SELECT body FROM records WHERE kind=? AND id=?", (kind, record_id)
            ).fetchone()
        if not row:
            raise UserError(f"This {kind} could not be found.")
        return json.loads(row[0])

    def list(self, kind: str):
        with self.lock:
            rows = self.db.execute(
                "SELECT body FROM records WHERE kind=? ORDER BY rowid DESC", (kind,)
            ).fetchall()
        return [json.loads(row[0]) for row in rows]

    def snapshot(self):
        """Stable complete catalogue export for portable backups."""
        with self.lock:
            return [
                {"kind": kind, "record": json.loads(body)}
                for kind, body in self.db.execute("SELECT kind, body FROM records").fetchall()
            ]

    def remove_records(self, records):
        records = list(records)
        with self.transaction():
            self.db.executemany("DELETE FROM records WHERE kind=? AND id=?", records)
            self._pending_changes.update(records)

    def close(self):
        self.changes.close()
        self.db.close()
