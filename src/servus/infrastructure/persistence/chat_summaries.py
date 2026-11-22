"""Paged queries over small conversation summaries, without reading message histories."""

import base64
import json
import re

from servus.core.config import UserError


class ChatSummaries:
    def __init__(self, store):
        self.store = store

    def list(self):
        with self.store.lock:
            rows = self.store.db.execute(
                "SELECT body FROM chat_summaries ORDER BY updated_at DESC, id DESC"
            ).fetchall()
        return [json.loads(row[0]) for row in rows]

    def get(self, chat_id):
        with self.store.lock:
            row = self.store.db.execute("SELECT body FROM chat_summaries WHERE id=?", (chat_id,)).fetchone()
        if not row:
            raise UserError("This chat could not be found.")
        return json.loads(row[0])

    def page(self, query="", archived=False, cursor=None, limit=40):
        limit = max(1, min(limit, 100))
        clauses, values = ["archived=?"], [int(archived)]
        words = re.findall(r"\w+", query, re.UNICODE)[:12]
        if words:
            clauses.append("rowid IN (SELECT rowid FROM chat_search WHERE chat_search MATCH ?)")
            values.append(" AND ".join('"' + word + '"*' for word in words))
        with self.store.lock:
            total = self.store.db.execute(
                "SELECT count(*) FROM chat_summaries WHERE " + " AND ".join(clauses), values
            ).fetchone()[0]
            if cursor:
                try:
                    position = json.loads(base64.urlsafe_b64decode(cursor))
                    if (
                        not isinstance(position, list)
                        or len(position) != 2
                        or not all(isinstance(v, str) for v in position)
                    ):
                        raise ValueError()
                except (ValueError, TypeError) as exc:
                    raise UserError("Invalid conversation page. Refresh the list.") from exc
                clauses.append("(updated_at,id) < (?,?)")
                values.extend(position)
            rows = self.store.db.execute(
                "SELECT body,updated_at,id FROM chat_summaries WHERE "
                + " AND ".join(clauses)
                + " ORDER BY updated_at DESC,id DESC LIMIT ?",
                [*values, limit + 1],
            ).fetchall()
        more = len(rows) > limit
        rows = rows[:limit]
        next_cursor = base64.urlsafe_b64encode(json.dumps(rows[-1][1:]).encode()).decode() if more else None
        return {"items": [json.loads(row[0]) for row in rows], "next_cursor": next_cursor, "total": total}
