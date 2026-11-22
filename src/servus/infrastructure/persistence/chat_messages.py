"""Indexed chat updates without deserializing and hashing the entire conversation."""

import json
from pathlib import Path

from servus.core.config import UserError
from servus.core.identity import now


class ChatMessages:
    def __init__(self, store):
        self.store = store

    def snapshot(self, chat_id, previous=None):
        with self.store.lock:
            version = self.store.db.execute(
                "SELECT epoch,revision FROM chat_versions WHERE chat_id=?", (chat_id,)
            ).fetchone()
            if not version:
                raise UserError("This chat could not be found.")
            since = -1
            if previous:
                try:
                    epoch, number = previous.split(":")
                    if epoch == version[0] and 0 <= int(number) <= version[1]:
                        since = int(number)
                except (ValueError, TypeError):
                    pass
            settings = json.loads(
                self.store.db.execute("SELECT body FROM chat_summaries WHERE id=?", (chat_id,)).fetchone()[0]
            )
            for key in ("message_count", "preview", "active"):
                settings.pop(key, None)
            order = [
                row[0]
                for row in self.store.db.execute(
                    "SELECT id FROM chat_messages WHERE chat_id=? ORDER BY position", (chat_id,)
                )
            ]
            messages = [
                json.loads(row[0])
                for row in self.store.db.execute(
                    "SELECT body FROM chat_messages WHERE chat_id=? AND revision>? ORDER BY position",
                    (chat_id, since),
                )
            ]
            return {
                "revision": f"{version[0]}:{version[1]}",
                "settings": settings,
                "order": order,
                "messages": messages,
            }

    def active(self):
        with self.store.lock:
            return [
                (row[0], json.loads(row[1]))
                for row in self.store.db.execute(
                    "SELECT chat_id,body FROM chat_messages WHERE json_extract(body,'$.status') IN ('queued','running')"
                )
            ]

    def patch(self, chat_id, message_id, changes):
        if set(changes) & {"id", "role"}:
            raise UserError("A message's identity cannot be changed.")
        finished = changes.get("status") in {"completed", "failed", "cancelled", "outcome_unknown"}
        with self.store.transaction(flush=finished):
            db = self.store.db
            row = db.execute(
                "SELECT position,body FROM chat_messages WHERE chat_id=? AND id=?", (chat_id, message_id)
            ).fetchone()
            if not row:
                raise UserError("This message could not be found.")
            message = json.loads(row[1])
            if all(key in message and message[key] == value for key, value in changes.items()):
                return message
            message.update(changes)
            body, stamp = json.dumps(message), now()
            db.execute("UPDATE chat_versions SET revision=revision+1 WHERE chat_id=?", (chat_id,))
            db.execute(
                "UPDATE chat_messages SET body=?,revision=(SELECT revision FROM chat_versions WHERE chat_id=?) WHERE chat_id=? AND id=?",
                (body, chat_id, chat_id, message_id),
            )
            db.execute("INSERT INTO chat_patch_guard VALUES(?)", (chat_id,))
            db.execute(
                "UPDATE records SET body=json_set(body,?,json(?),'$.updated_at',?) WHERE kind='chat' AND id=?",
                (f"$.messages[{row[0]}]", body, stamp, chat_id),
            )
            db.execute("DELETE FROM chat_patch_guard WHERE chat_id=?", (chat_id,))
            preview = db.execute(
                "SELECT substr(json_extract(body,'$.content'),1,100) FROM chat_messages WHERE chat_id=? AND json_extract(body,'$.content')!='' ORDER BY position DESC LIMIT 1",
                (chat_id,),
            ).fetchone()
            active = db.execute(
                "SELECT EXISTS(SELECT 1 FROM chat_messages WHERE chat_id=? AND json_extract(body,'$.status') IN ('queued','running'))",
                (chat_id,),
            ).fetchone()[0]
            db.execute(
                "UPDATE chat_summaries SET preview=?,updated_at=?,body=json_set(body,'$.preview',?,'$.updated_at',?,'$.active',json(?)) WHERE id=?",
                (
                    preview[0] if preview else "",
                    stamp,
                    preview[0] if preview else "",
                    stamp,
                    "true" if active else "false",
                    chat_id,
                ),
            )
            self.store._pending_changes.add(("chat", chat_id))
            if finished:
                record = db.execute(
                    "SELECT body FROM records WHERE kind='chat' AND id=?", (chat_id,)
                ).fetchone()[0]
                path = self.store.settings.data_dir / "chats" / chat_id / "chat.json"
                db.execute("INSERT OR REPLACE INTO file_writes VALUES(?,?)", (str(Path(path)), record))
            return message
