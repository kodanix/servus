"""Short facts a person wants Servus to know in every chat."""

from servus.core.config import UserError
from servus.core.identity import now, uid

LIMIT = 60


class Memories:
    def __init__(self, store):
        self.store = store

    def list(self):
        return sorted(self.store.list("memory"), key=lambda row: row["created_at"])

    def add(self, text):
        text = " ".join(str(text).split())[:300]
        if not text:
            raise UserError("Write what Servus should remember.")
        rows = self.list()
        existing = next((row for row in rows if row["text"].casefold() == text.casefold()), None)
        if existing:
            return existing
        if len(rows) >= LIMIT:
            raise UserError("The memory is full. Remove something in Settings > Memory first.")
        return self.store.put("memory", {"id": uid(), "text": text, "created_at": now()})

    def remove(self, identity):
        self.store.get("memory", identity)
        self.store.remove_records([("memory", identity)])
        return {"deleted": True}

    def prompt(self):
        rows = [row["text"] for row in self.list()][-30:]
        return (
            "\n\nWhat the user asked you to remember:\n" + "\n".join("- " + row for row in rows)
            if rows
            else ""
        )
