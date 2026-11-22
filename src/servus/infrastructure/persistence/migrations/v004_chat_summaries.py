"""Materialized chat summaries, maintained in the same transaction as records."""


def upgrade(db):
    db.execute("""CREATE TABLE chat_summaries (
        id TEXT PRIMARY KEY, title TEXT NOT NULL, preview TEXT NOT NULL,
        archived INTEGER NOT NULL, updated_at TEXT NOT NULL, body TEXT NOT NULL
    )""")
    db.execute("CREATE INDEX chat_summary_order ON chat_summaries(archived, updated_at DESC, id DESC)")
    db.execute(
        "CREATE VIRTUAL TABLE chat_search USING fts5(title, preview, content='chat_summaries', content_rowid='rowid', tokenize='unicode61 remove_diacritics 2')"
    )
    for operation, statements in {
        "INSERT": "INSERT INTO chat_search(rowid,title,preview) VALUES(new.rowid,new.title,new.preview);",
        "DELETE": "INSERT INTO chat_search(chat_search,rowid,title,preview) VALUES('delete',old.rowid,old.title,old.preview);",
        "UPDATE": "INSERT INTO chat_search(chat_search,rowid,title,preview) VALUES('delete',old.rowid,old.title,old.preview); INSERT INTO chat_search(rowid,title,preview) VALUES(new.rowid,new.title,new.preview);",
    }.items():
        db.execute(
            f"CREATE TRIGGER chat_search_{operation.lower()} AFTER {operation} ON chat_summaries BEGIN {statements} END"
        )
    select = """SELECT id,
        COALESCE(json_extract(body,'$.title'),''),
        COALESCE((SELECT substr(json_extract(value,'$.content'),1,100) FROM json_each(body,'$.messages') WHERE json_extract(value,'$.content') != '' ORDER BY CAST(key AS INTEGER) DESC LIMIT 1),''),
        COALESCE(json_extract(body,'$.archived'),0), COALESCE(json_extract(body,'$.updated_at'),''),
        json_set(json_remove(body,'$.messages'),
            '$.message_count',COALESCE(json_array_length(body,'$.messages'),0),
            '$.preview',COALESCE((SELECT substr(json_extract(value,'$.content'),1,100) FROM json_each(body,'$.messages') WHERE json_extract(value,'$.content') != '' ORDER BY CAST(key AS INTEGER) DESC LIMIT 1),''),
            '$.active',json(CASE WHEN EXISTS(SELECT 1 FROM json_each(body,'$.messages') WHERE json_extract(value,'$.status') IN ('running','queued')) THEN 'true' ELSE 'false' END))
        FROM records WHERE kind='chat'"""
    db.execute("INSERT INTO chat_summaries " + select)
    # UPSERT preserves rowids and fires UPDATE triggers for the FTS mirror.
    upsert = " ON CONFLICT(id) DO UPDATE SET title=excluded.title,preview=excluded.preview,archived=excluded.archived,updated_at=excluded.updated_at,body=excluded.body;"
    for operation in ("INSERT", "UPDATE"):
        db.execute(
            f"CREATE TRIGGER chat_summary_{operation.lower()} AFTER {operation} ON records WHEN new.kind='chat' BEGIN INSERT INTO chat_summaries "
            + select
            + " AND id=new.id"
            + upsert
            + " END"
        )
    db.execute(
        "CREATE TRIGGER chat_summary_delete AFTER DELETE ON records WHEN old.kind='chat' BEGIN DELETE FROM chat_summaries WHERE id=old.id; END"
    )
