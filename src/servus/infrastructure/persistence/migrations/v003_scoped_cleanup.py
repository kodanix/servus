"""Separate durable profile cleanup from existing image-only deletion intents."""


def upgrade(db):
    db.execute("ALTER TABLE file_deletes ADD COLUMN scope TEXT NOT NULL DEFAULT 'image-output'")
