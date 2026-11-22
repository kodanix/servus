"""Derived, project-scoped text index. Portable source records/files remain authoritative."""

import re


class DocumentIndex:
    def __init__(self, store):
        self.store = store
        with store.transaction():
            store.db.execute(
                "CREATE TABLE IF NOT EXISTS document_index_versions (id TEXT PRIMARY KEY, digest TEXT NOT NULL)"
            )
            store.db.execute(
                "CREATE VIRTUAL TABLE IF NOT EXISTS document_search USING fts5(document_id UNINDEXED,project_id UNINDEXED,citation UNINDEXED,locator UNINDEXED,name,text,tokenize='unicode61 remove_diacritics 2')"
            )
            store.db.execute(
                "CREATE TRIGGER IF NOT EXISTS document_search_delete AFTER DELETE ON records WHEN old.kind='document' BEGIN DELETE FROM document_search WHERE document_id=old.id; DELETE FROM document_index_versions WHERE id=old.id; END"
            )

    def current(self, identity, digest):
        with self.store.lock:
            row = self.store.db.execute(
                "SELECT digest FROM document_index_versions WHERE id=?", (identity,)
            ).fetchone()
        return row is not None and row[0] == digest

    def replace(self, record, chunks):
        with self.store.transaction():
            self.store.db.execute("DELETE FROM document_search WHERE document_id=?", (record["id"],))
            self.store.db.executemany(
                "INSERT INTO document_search(document_id,project_id,citation,locator,name,text) VALUES (?,?,?,?,?,?)",
                [
                    (
                        record["id"],
                        record["project_id"],
                        chunk["citation"],
                        chunk["locator"],
                        record["name"],
                        chunk["text"],
                    )
                    for chunk in chunks
                ],
            )
            self.store.db.execute(
                "INSERT OR REPLACE INTO document_index_versions VALUES (?,?)",
                (record["id"], record["sha256"]),
            )

    def remove(self, identity):
        with self.store.transaction():
            self.store.db.execute("DELETE FROM document_search WHERE document_id=?", (identity,))
            self.store.db.execute("DELETE FROM document_index_versions WHERE id=?", (identity,))

    def clear(self):
        with self.store.transaction():
            self.store.db.execute("DELETE FROM document_search")
            self.store.db.execute("DELETE FROM document_index_versions")

    def search(self, project_id, query, document_ids=None, limit=12):
        conditions = ["project_id=?"]
        values = [project_id]
        if document_ids is not None:
            if not document_ids:
                return []
            conditions.append("document_id IN (" + ",".join("?" for _ in document_ids) + ")")
            values.extend(document_ids)
        words = re.findall(r"\w+", query, re.UNICODE)[:16]
        order = "rowid"
        if words:
            conditions.append("document_search MATCH ?")
            values.append(" OR ".join('"' + word + '"*' for word in words))
            order = "bm25(document_search)"
        with self.store.lock:
            rows = self.store.db.execute(
                "SELECT document_id,citation,locator,name,text FROM document_search WHERE "
                + " AND ".join(conditions)
                + " ORDER BY "
                + order
                + " LIMIT ?",
                [*values, max(1, min(limit, 100))],
            ).fetchall()
        return [
            dict(zip(("document_id", "citation", "locator", "name", "text"), row, strict=True))
            for row in rows
        ]
