import json
import sqlite3
from concurrent.futures import ThreadPoolExecutor

import pytest

from servus.core.config import UserError
from servus.infrastructure.persistence.store import Store


@pytest.fixture
def store(settings):
    settings.prepare()
    store = Store(settings)
    yield store
    store.close()


def test_nested_write_waits_for_commit_and_explicit_replay(store, tmp_path):
    mirror = tmp_path / "record.json"
    with store.transaction():
        store.persist("test", {"id": "one", "value": 1}, mirror)
        assert not mirror.exists()
    assert store.get("test", "one")["value"] == 1
    assert not mirror.exists()
    store.flush_files()
    assert json.loads(mirror.read_text())["value"] == 1


def test_caught_nested_failure_rolls_back_the_whole_unit(store, tmp_path):
    mirror = tmp_path / "record.json"
    with pytest.raises(UserError, match="earlier write failure"):
        with store.transaction(flush=True):
            store.persist("test", {"id": "one"}, mirror)
            try:
                with store.transaction():
                    store.put("test", {"id": "two"})
                    raise RuntimeError("failed inner operation")
            except RuntimeError:
                pass
    assert store.list("test") == []
    store.flush_files()
    assert not mirror.exists()


def test_commit_failure_rolls_back_and_allows_the_next_transaction(store):
    connection = store.db

    class FailOnce:
        def __getattr__(self, name):
            return getattr(connection, name)

        def commit(self):
            store.db = connection
            raise sqlite3.OperationalError("simulated full disk at commit")

    store.db = FailOnce()
    with pytest.raises(sqlite3.OperationalError, match="full disk"):
        store.put("test", {"id": "failed"})
    assert not connection.in_transaction
    assert store.list("test") == []
    store.put("test", {"id": "next"})
    assert store.get("test", "next")["id"] == "next"


def test_separate_connections_do_not_lose_read_modify_write_updates(store, settings):
    other = Store(settings)
    store.put("counter", {"id": "one", "value": 0})

    def increment(connection):
        for _ in range(25):
            with connection.transaction():
                record = connection.get("counter", "one")
                record["value"] += 1
                connection.put("counter", record)

    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            first, second = pool.submit(increment, store), pool.submit(increment, other)
            first.result()
            second.result()
        assert store.get("counter", "one")["value"] == 50
    finally:
        other.close()
