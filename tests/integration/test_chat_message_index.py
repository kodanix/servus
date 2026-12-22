import json
import sqlite3
from pathlib import Path

import pytest

from servus.infrastructure.persistence.chat_messages import ChatMessages
from servus.infrastructure.persistence.migrations import (
    v001_catalogue,
    v002_image_cleanup,
    v003_scoped_cleanup,
    v004_chat_summaries,
)
from servus.infrastructure.persistence.store import Store


def transcript(client, app, title="Fixture"):
    chat = client.post("/api/text/chats", json={"title": title, "assistant_enabled": False}).json()
    chat["messages"] = [
        {"id": "shared-user", "role": "user", "status": "completed", "content": "Question"},
        {"id": "shared-answer", "role": "assistant", "status": "completed", "content": title},
    ]
    app.state.chats.persist(chat)
    return chat


def test_v4_upgrade_preserves_portable_records_and_durable_revision(settings):
    settings.data_dir.mkdir(parents=True)
    db = sqlite3.connect(settings.data_dir / "library.sqlite3")
    for migration in (v001_catalogue, v002_image_cleanup, v003_scoped_cleanup, v004_chat_summaries):
        migration.upgrade(db)
    folder = settings.data_dir / "chats" / "old-chat"
    folder.mkdir(parents=True)
    chat = {
        "id": "old-chat",
        "folder": str(folder),
        "title": "Old conversation",
        "updated_at": "2026-01-01",
        "messages": [
            {"id": "old-answer", "role": "assistant", "content": "Preserved árvíztűrő", "status": "completed"}
        ],
    }
    (folder / "chat.json").write_text(json.dumps(chat), encoding="utf-8")
    db.execute("INSERT INTO records VALUES (?,?,?)", ("chat", chat["id"], json.dumps(chat)))
    db.execute("PRAGMA user_version=4")
    db.commit()
    db.close()
    store = Store(settings)
    try:
        messages = ChatMessages(store)
        before = messages.snapshot(chat["id"])
        assert before["messages"] == chat["messages"]
        assert store.get("chat", chat["id"]) == chat
        messages.patch(chat["id"], "old-answer", {"content": "Updated árvíztűrő", "status": "completed"})
        changed = messages.snapshot(chat["id"], before["revision"])
        assert changed["messages"][0]["content"] == "Updated árvíztűrő"
        assert (
            json.loads((folder / "chat.json").read_text(encoding="utf-8"))["messages"] == changed["messages"]
        )
    finally:
        store.close()
    reopened = Store(settings)
    try:
        assert ChatMessages(reopened).snapshot(chat["id"], changed["revision"])["messages"] == []
        assert list((settings.data_dir / "upgrade-backups").glob("catalogue-v4-*.sqlite3"))
    finally:
        reopened.close()


def test_same_message_identifiers_never_cross_chat_boundaries(client, app):
    one, two = transcript(client, app, "One"), transcript(client, app, "Two")
    messages = app.state.chats.updates
    one_revision = messages.snapshot(one["id"])["revision"]
    two_revision = messages.snapshot(two["id"])["revision"]
    messages.patch(one["id"], "shared-answer", {"content": "Only one", "status": "completed"})
    assert messages.snapshot(two["id"], two_revision)["messages"] == []
    assert messages.snapshot(two["id"], one_revision)["messages"][-1]["content"] == "Two"
    assert app.state.store.get("chat", two["id"])["messages"] == two["messages"]


def test_v4_migration_keeps_messages_without_ids_and_preserves_valid_ids(settings):
    settings.data_dir.mkdir(parents=True)
    with sqlite3.connect(settings.data_dir / "library.sqlite3") as db:
        for migration in (v001_catalogue, v002_image_cleanup, v003_scoped_cleanup, v004_chat_summaries):
            migration.upgrade(db)
        chat = {
            "id": "legacy-minimal",
            "title": "Minimal legacy record",
            "messages": [
                {"role": "user", "content": "Original question"},
                {"id": "valid", "role": "assistant", "content": "Original answer"},
                {"role": "user", "content": "Follow-up question"},
            ],
        }
        db.execute("INSERT INTO records VALUES (?,?,?)", ("chat", chat["id"], json.dumps(chat)))
        db.execute("PRAGMA user_version=4")
    store = Store(settings)
    try:
        snapshot = ChatMessages(store).snapshot(chat["id"])
        assert snapshot["order"] == ["__servus_legacy_0_0", "valid", "__servus_legacy_2_0"]
        assert [message["content"] for message in snapshot["messages"]] == [
            message["content"] for message in chat["messages"]
        ]
        assert store.get("chat", chat["id"]) == chat
    finally:
        store.close()
    reopened = Store(settings)
    try:
        assert ChatMessages(reopened).snapshot(chat["id"]) == snapshot
    finally:
        reopened.close()


def test_legacy_messages_without_ids_and_duplicate_ids_are_kept_and_normalized(client, app):
    chat = transcript(client, app)
    chat["messages"] = [
        {"role": "user", "content": "No identity"},
        {"id": "kept", "role": "assistant", "content": "First valid", "status": "completed"},
        {"id": "kept", "role": "assistant", "content": "Duplicate valid", "status": "completed"},
        {
            "id": "__servus_legacy_0_0",
            "role": "assistant",
            "content": "Collision reserved",
            "status": "completed",
        },
        {"role": "assistant", "status": "failed"},
    ]
    app.state.store.put("chat", chat)
    first = app.state.chats.updates.snapshot(chat["id"])
    assert len(first["messages"]) == 5
    ids = first["order"]
    assert len(set(ids)) == 5 and ids[1] == "kept" and ids[3] == "__servus_legacy_0_0"
    assert ids[0] == "__servus_legacy_0_1"
    assert first["messages"][4]["content"] == ""
    assert first["messages"][0]["status"] == "completed"
    normalized = client.get(f"/api/text/chats/{chat['id']}")
    assert normalized.status_code == 200, normalized.text
    assert [message["id"] for message in normalized.json()["messages"]] == ids
    assert [message["id"] for message in app.state.store.get("chat", chat["id"])["messages"]] == ids


def test_replacement_restores_order_and_deletion_recreation_resets_revision(client, app):
    chat = transcript(client, app)
    messages = app.state.chats.updates
    previous = messages.snapshot(chat["id"])
    chat["messages"] = [
        chat["messages"][1],
        {"id": "third", "role": "user", "content": "Imported new message", "status": "completed"},
    ]
    app.state.chats.persist(chat)
    update = messages.snapshot(chat["id"], previous["revision"])
    assert update["order"] == ["shared-answer", "third"]
    assert [message["id"] for message in update["messages"]] == update["order"]
    app.state.store.remove_records([("chat", chat["id"])])
    app.state.chats.persist(chat)
    recreated = messages.snapshot(chat["id"], update["revision"])
    assert recreated["revision"].split(":")[0] != update["revision"].split(":")[0]
    assert len(recreated["messages"]) == 2


def test_patch_failure_rolls_back_record_revisions_summary_and_guard(client, app):
    chat = transcript(client, app)
    store = app.state.store
    messages = app.state.chats.updates
    original = messages.snapshot(chat["id"])
    version = store.changes.version
    with store.transaction():
        store.db.execute(
            "CREATE TRIGGER reject_index_fixture BEFORE UPDATE ON records WHEN new.kind='chat' BEGIN SELECT RAISE(ABORT,'fixture rejection'); END"
        )
    try:
        with pytest.raises(sqlite3.IntegrityError, match="fixture rejection"):
            messages.patch(chat["id"], "shared-answer", {"content": "Never committed", "status": "completed"})
        assert messages.snapshot(chat["id"]) == original
        assert store.get("chat", chat["id"])["messages"] == chat["messages"]
        assert store.db.execute("SELECT count(*) FROM chat_patch_guard").fetchone()[0] == 0
        assert store.changes.version == version
        assert not app.state.chats.summaries.page("Never")["items"]
    finally:
        with store.transaction():
            store.db.execute("DROP TRIGGER reject_index_fixture")
    messages.patch(chat["id"], "shared-answer", {"content": "Committed papaya", "status": "completed"})
    assert len(app.state.chats.summaries.page("papaya")["items"]) == 1
    committed = messages.snapshot(chat["id"])
    messages.patch(chat["id"], "shared-answer", {"content": "Committed papaya", "status": "completed"})
    assert messages.snapshot(chat["id"]) == committed


def test_active_reconciliation_uses_bounded_active_index_and_recovers_terminal_job(client, app):
    chat = transcript(client, app)
    chat["messages"][-1].update(status="running", job_id="interrupted-job", content="Partial answer")
    app.state.chats.persist(chat)
    store = app.state.store
    store.put("job", {"id": "interrupted-job", "status": "failed", "message": "Interrupted fixture"})
    with store.lock:
        plan = store.db.execute(
            "EXPLAIN QUERY PLAN SELECT chat_id,body FROM chat_messages WHERE json_extract(body,'$.status') IN ('queued','running')"
        ).fetchall()
    assert any("chat_message_active" in str(row) for row in plan)
    app.state.chats.reconcile_active()
    assert app.state.chats.updates.active() == []
    assert store.get("chat", chat["id"])["messages"][-1]["status"] == "failed"
    saved = json.loads((Path(chat["folder"]) / "chat.json").read_text(encoding="utf-8"))
    assert saved["messages"][-1]["content"] == "Partial answer"
    assert saved["messages"][-1]["error"] == "Interrupted fixture"
