"""Personal, project-scoped input connections; no sending or account management."""

import hashlib

from servus.core.config import UserError
from servus.core.identity import now, uid
from servus.infrastructure.mail.imap import read_mail
from servus.infrastructure.secrets.vault import CredentialVault

PUBLIC = {
    "id",
    "project_id",
    "name",
    "host",
    "port",
    "username",
    "folder",
    "storage",
    "enabled",
    "created_at",
}


class Connections:
    def __init__(self, store, jobs, vault=None, reader=read_mail):
        self.store, self.jobs, self.reader = store, jobs, reader
        identity = next((row for row in store.list("settings") if row["id"] == "mail_identity"), None)
        if not identity:
            identity = {"id": "mail_identity", "namespace": "mail-" + uid()}
            store.put("settings", identity)
        self.namespace = identity["namespace"]
        self.vault = vault or CredentialVault(self.namespace)

    def close(self):
        self.vault.close()

    def public(self, record):
        return {
            **{key: record[key] for key in PUBLIC if key in record},
            "has_secret": self.has_secret(record),
        }

    def has_secret(self, record):
        return record.get("credential_namespace") == self.namespace and self.vault.has(
            record.get("credential_ref"), record.get("storage")
        )

    def list(self, project_id):
        self.store.get("project", project_id)
        return [
            self.public(row) for row in self.store.list("mail_connection") if row["project_id"] == project_id
        ]

    def create(self, request):
        project = self.store.get("project", request.project_id)
        if project.get("archived"):
            raise UserError("Restore this project before adding a connection.")
        reference = self.vault.save(request.password.get_secret_value(), request.storage)
        record = {
            **request.model_dump(exclude={"password"}),
            "id": uid(),
            "created_at": now(),
            "credential_ref": reference,
            "credential_namespace": self.namespace,
        }
        try:
            self.store.put("mail_connection", record)
        except BaseException:
            self.vault.delete(reference, request.storage)
            raise
        return self.public(record)

    def configure(self, identity, enabled):
        record = self.store.get("mail_connection", identity)
        project = self.store.get("project", record["project_id"])
        if enabled and project.get("archived"):
            raise UserError("Restore this project before enabling its mailbox.")
        record["enabled"] = enabled
        self.store.put("mail_connection", record)
        return self.public(record)

    def delete(self, identity, confirmation):
        record = self.store.get("mail_connection", identity)
        if confirmation != record["name"]:
            raise UserError("Type the connection name to remove it and its saved credential.")
        if record.get("credential_namespace") == self.namespace:
            self.vault.delete(record.get("credential_ref"), record.get("storage"))
        self.store.remove_records([("mail_connection", identity)])
        return {"deleted": True}

    def delete_project(self, project_id):
        for record in self.store.list("mail_connection"):
            if record.get("project_id") != project_id:
                continue
            if not record.get("credential_ref"):
                self.store.remove_records([("mail_connection", record["id"])])
            else:
                self.delete(record["id"], record["name"])

    def task_input(self, config, project_id, context):
        record = self.store.get("mail_connection", config["source_id"])
        if record["project_id"] != project_id or not record.get("enabled"):
            raise UserError("This mailbox is disabled or belongs to another project.")
        project = self.store.get("project", project_id)
        if project.get("archived"):
            raise UserError("Restore this project before reading its mailbox.")
        if not self.has_secret(record):
            raise UserError("Reconnect this mailbox in the project's Connections tab.")
        password = self.vault.get(record["credential_ref"], record["storage"])
        rows = self.reader(record, password, context, min(20, max(1, config.get("max_items", 10))))
        context.check()
        current = self.store.get("mail_connection", record["id"])
        if not current.get("enabled"):
            raise UserError("Mailbox access was turned off during this read.")
        query = config.get("query", "").strip().casefold()
        if query:
            rows = [row for row in rows if query in (row["subject"] + " " + row["text"]).casefold()]
        sources = []
        note = "Recent message previews only; omitted body text and attachments are unknown.\n\n"
        remaining = 24000 - len(note)
        selected = rows[:20]
        for index, row in enumerate(selected):
            text = f"From: {row['from']}\nDate: {row['date']}\n{row['text']}"
            name = str(row["subject"])[:500] or record["name"]
            citation = f"[Mail {record['id'][:8]}:{row['uid']}]"
            available = remaining // (len(selected) - index) - len(name) - len(citation) - 4
            if available < 100:
                break
            text = text[: min(9000, available)]
            sources.append(
                {
                    "kind": "imap",
                    "id": record["id"],
                    "name": str(row["subject"])[:500] or record["name"],
                    "citation": citation,
                    "locator": f"{record['folder']} · UID {row['uid']} · {row['date']} · message preview",
                    "text": text,
                    "sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(),
                    "preview_only": True,
                }
            )
            remaining -= len(name) + len(citation) + len(text) + 4
        return {
            "text": note
            + "\n\n".join(f"{source['citation']} {source['name']}\n{source['text']}" for source in sources),
            "sources": sources,
            "message_count": len(rows),
        }

    def test(self, identity):
        record = self.store.get("mail_connection", identity)

        def work(context):
            result = self.task_input({"source_id": identity, "max_items": 1}, record["project_id"], context)
            return {"connection_id": identity, "message_count": result["message_count"]}

        return self.jobs.submit(
            "connection-check", "Checking mailbox connection", work, record["project_id"], lane="tool"
        )
