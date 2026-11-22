"""Initial catalogue and durable write/move intents."""


def upgrade(db):
    db.execute("CREATE TABLE IF NOT EXISTS records (kind TEXT, id TEXT PRIMARY KEY, body TEXT)")
    db.execute("CREATE INDEX IF NOT EXISTS records_kind ON records(kind)")
    db.execute("CREATE TABLE IF NOT EXISTS file_writes (path TEXT PRIMARY KEY, content TEXT NOT NULL)")
    db.execute("CREATE TABLE IF NOT EXISTS file_moves (path TEXT PRIMARY KEY, source TEXT NOT NULL)")
