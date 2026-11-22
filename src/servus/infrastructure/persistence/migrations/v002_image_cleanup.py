"""Recoverable exact-file image deletion and repair of early v1 catalogues."""

from . import v001_catalogue


def upgrade(db):
    # Early v1 catalogues can contain only records; ensure their durable mirror
    # tables exist before applying subsequent cleanup migrations.
    v001_catalogue.upgrade(db)
    db.execute("CREATE TABLE IF NOT EXISTS file_deletes (path TEXT PRIMARY KEY)")
