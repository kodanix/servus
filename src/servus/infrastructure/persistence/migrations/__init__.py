import sqlite3
from datetime import UTC, datetime

from servus.core.config import UserError

from . import v001_catalogue, v002_image_cleanup, v003_scoped_cleanup, v004_chat_summaries, v005_chat_messages

MIGRATIONS = (
    (1, v001_catalogue.upgrade),
    (2, v002_image_cleanup.upgrade),
    (3, v003_scoped_cleanup.upgrade),
    (4, v004_chat_summaries.upgrade),
    (5, v005_chat_messages.upgrade),
)
VERSION = MIGRATIONS[-1][0]


def migrate(db, data_dir):
    current = db.execute("PRAGMA user_version").fetchone()[0]
    if current > VERSION:
        raise UserError("This library needs a newer version of Servus. Upgrade before opening it.")
    if current == VERSION:
        return
    if db.execute("SELECT name FROM sqlite_master WHERE name='records'").fetchone():
        folder = data_dir / "upgrade-backups"
        folder.mkdir(exist_ok=True)
        stamp = datetime.now(UTC).strftime("%Y%m%d-%H%M%S-%f")
        with sqlite3.connect(folder / f"catalogue-v{current}-{stamp}.sqlite3") as backup:
            db.backup(backup)
    with db:
        db.execute("BEGIN IMMEDIATE")
        for version, upgrade in MIGRATIONS:
            if version > current:
                upgrade(db)
                db.execute(f"PRAGMA user_version={version}")
