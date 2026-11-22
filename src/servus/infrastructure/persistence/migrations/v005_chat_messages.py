"""Durable per-message revisions; legacy records remain complete and portable."""


def message_rows(body, chat_id):
    """Normalize only the derived rows, keeping valid IDs and every legacy message."""
    return f"""SELECT chat_id,id,position,
      json_set(value,'$.id',id,'$.content',COALESCE(json_extract(value,'$.content'),''),
        '$.status',COALESCE(json_extract(value,'$.status'),'completed')) AS body
      FROM (SELECT {chat_id} AS chat_id,CAST(m.key AS INTEGER) AS position,m.value,
        CASE WHEN json_type(m.value,'$.id')='text' AND length(json_extract(m.value,'$.id'))>0
            AND m.occurrence=1 THEN json_extract(m.value,'$.id')
          ELSE (WITH RECURSIVE candidates(n) AS (
            SELECT 0 UNION ALL SELECT n+1 FROM candidates WHERE EXISTS (
              SELECT 1 FROM json_each({body},'$.messages') existing
              WHERE json_extract(existing.value,'$.id')='__servus_legacy_'||m.key||'_'||n))
            SELECT '__servus_legacy_'||m.key||'_'||n FROM candidates ORDER BY n DESC LIMIT 1)
        END AS id
        FROM (SELECT key,value,row_number() OVER (
          PARTITION BY json_extract(value,'$.id') ORDER BY CAST(key AS INTEGER)) AS occurrence
          FROM json_each({body},'$.messages')) m)"""


def upgrade(db):
    db.execute("CREATE TABLE chat_patch_guard(chat_id TEXT PRIMARY KEY)")
    db.execute(
        "CREATE TABLE chat_versions(chat_id TEXT PRIMARY KEY, revision INTEGER NOT NULL, epoch TEXT NOT NULL)"
    )
    db.execute("""CREATE TABLE chat_messages(
        chat_id TEXT NOT NULL, id TEXT NOT NULL, position INTEGER NOT NULL,
        revision INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(chat_id,id))""")
    db.execute("CREATE INDEX chat_message_position ON chat_messages(chat_id,position)")
    db.execute("CREATE INDEX chat_message_revision ON chat_messages(chat_id,revision)")
    db.execute(
        "CREATE INDEX chat_message_active ON chat_messages(chat_id) WHERE json_extract(body,'$.status') IN ('queued','running')"
    )
    db.execute(
        "INSERT INTO chat_versions SELECT id,1,lower(hex(randomblob(8))) FROM records WHERE kind='chat'"
    )
    initial = message_rows(":body", ":chat_id")
    for chat_id, body in db.execute("SELECT id,body FROM records WHERE kind='chat'"):
        db.execute(
            "INSERT INTO chat_messages SELECT chat_id,id,position,1,body FROM (" + initial + ")",
            {"body": body, "chat_id": chat_id},
        )
    # Incremental patches maintain both indexes explicitly and skip full-history triggers.
    for name in ("chat_summary_insert", "chat_summary_update"):
        sql = db.execute("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?", (name,)).fetchone()[
            0
        ]
        db.execute("DROP TRIGGER " + name)
        db.execute(
            sql.replace(
                "WHEN new.kind='chat'",
                "WHEN new.kind='chat' AND NOT EXISTS(SELECT 1 FROM chat_patch_guard WHERE chat_id=new.id)",
            )
        )
    for operation in ("INSERT", "UPDATE"):
        rows = message_rows("new.body", "new.id")
        db.execute(f"""CREATE TRIGGER chat_messages_{operation.lower()} AFTER {operation} ON records
          WHEN new.kind='chat' AND NOT EXISTS(SELECT 1 FROM chat_patch_guard WHERE chat_id=new.id)
          BEGIN
            INSERT INTO chat_versions VALUES(new.id,1,lower(hex(randomblob(8))))
              ON CONFLICT(chat_id) DO UPDATE SET revision=revision+1;
            DELETE FROM chat_messages WHERE chat_id=new.id AND id NOT IN
              (SELECT id FROM ({rows}));
            INSERT INTO chat_messages
              SELECT chat_id,id,position,
                (SELECT revision FROM chat_versions WHERE chat_id=new.id),body
              FROM ({rows}) WHERE 1
              ON CONFLICT(chat_id,id) DO UPDATE SET position=excluded.position,
                revision=excluded.revision,body=excluded.body
              WHERE chat_messages.body != excluded.body OR chat_messages.position != excluded.position;
          END""")
    db.execute("""CREATE TRIGGER chat_messages_delete AFTER DELETE ON records WHEN old.kind='chat'
      BEGIN DELETE FROM chat_messages WHERE chat_id=old.id;
      DELETE FROM chat_versions WHERE chat_id=old.id; END""")
