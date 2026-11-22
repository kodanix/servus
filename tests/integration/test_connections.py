import io
import threading
from types import SimpleNamespace

import pytest

from servus.core.config import Cancelled, UserError
from servus.infrastructure.mail import imap
from servus.infrastructure.persistence.store import Store
from servus.modules.connections.schemas import MailConnection
from servus.modules.connections.service import Connections
from servus.modules.projects.repository import ProjectRepository
from servus.runtime.jobs import Jobs


class Vault:
    def __init__(self):
        self.values = {}
        self.fail_delete = False

    def save(self, value, mode):
        identity = str(len(self.values) + 1)
        self.values[identity] = value
        return identity

    def has(self, identity, mode):
        return identity in self.values

    def get(self, identity, mode):
        return self.values[identity]

    def delete(self, identity, mode):
        if self.fail_delete:
            raise UserError("Vault is locked")
        self.values.pop(identity, None)

    def close(self):
        self.values.clear()


@pytest.fixture
def mailbox(settings):
    settings.prepare()
    store = Store(settings)
    jobs = Jobs(store)
    project = ProjectRepository(store).create("Mailbox fixture")
    vault = Vault()
    service = Connections(
        store,
        jobs,
        vault=vault,
        reader=lambda *args: [
            {
                "uid": "42",
                "subject": "Receipt",
                "from": "shop@example.invalid",
                "date": "Today",
                "text": "Total EUR 12.00",
            }
        ],
    )
    record = service.create(
        MailConnection(
            project_id=project["id"],
            name="Work mail",
            host="mail.example.invalid",
            username="user",
            password="fixture-secret",
        )
    )
    yield service, record, vault
    service.close()
    jobs.close()
    store.close()


def test_mail_secrets_never_enter_catalogue_or_response(mailbox):
    service, record, _ = mailbox
    assert "fixture-secret" not in str(record)
    assert "fixture-secret" not in str(service.store.snapshot())
    assert "credential_ref" not in record


def test_mail_sources_capture_uid_content_and_project_scope(mailbox):
    service, record, _ = mailbox
    context = SimpleNamespace(check=lambda: None)
    value = service.task_input({"source_id": record["id"]}, record["project_id"], context)
    assert value["message_count"] == 1
    assert "Total EUR 12.00" in value["text"]
    assert "UID 42" in value["sources"][0]["locator"]
    assert len(value["sources"][0]["sha256"]) == 64
    with pytest.raises(UserError, match="another project"):
        service.task_input({"source_id": record["id"]}, "other", context)
    service.configure(record["id"], False)
    with pytest.raises(UserError, match="disabled"):
        service.task_input({"source_id": record["id"]}, record["project_id"], context)


def test_mail_preview_budget_keeps_every_selected_message_visible(mailbox):
    service, record, _ = mailbox
    service.reader = lambda *args: [
        {
            "uid": str(index + 1),
            "subject": "Subject " * 60,
            "from": "Sender",
            "date": "Today",
            "text": "Body " * 1600,
        }
        for index in range(20)
    ]
    value = service.task_input(
        {"source_id": record["id"], "max_items": 20},
        record["project_id"],
        SimpleNamespace(check=lambda: None),
    )
    assert len(value["text"]) <= 24000
    assert len(value["sources"]) == 20
    assert all(
        "message preview" in source["locator"] and source["preview_only"] for source in value["sources"]
    )
    assert "omitted body text" in value["text"]


def test_project_deletion_keeps_record_if_vault_is_locked(mailbox):
    service, record, vault = mailbox
    vault.fail_delete = True
    with pytest.raises(UserError, match="locked"):
        service.delete_project(record["project_id"])
    assert service.store.get("mail_connection", record["id"])
    vault.fail_delete = False
    service.delete_project(record["project_id"])
    assert not service.list(record["project_id"])
    assert not vault.values


def test_project_deletion_accepts_restored_record_without_credential(mailbox):
    service, record, vault = mailbox
    service.store.put(
        "mail_connection", {"id": "restored", "project_id": record["project_id"], "status": "disabled"}
    )
    service.delete_project(record["project_id"])
    assert not service.store.list("mail_connection")


def test_mailbox_limits_and_utf7_encoding(monkeypatch):
    client = imap.ReadOnlyIMAP.__new__(imap.ReadOnlyIMAP)
    client.received = imap.MAX_SESSION
    client.file = io.BytesIO(b"hello\r\n")
    with pytest.raises(UserError, match="too much data"):
        client.readline()
    with pytest.raises(UserError, match="safe preview size"):
        client.read(imap.MAX_MESSAGE + 1)
    assert imap.mailbox_name("Work & notes") == '"Work &- notes"'
    assert imap.mailbox_name("Üzenetek").isascii()
    monkeypatch.setattr(
        imap.socket, "getaddrinfo", lambda *args, **kwargs: [(None, None, None, None, ("127.0.0.1", 993))]
    )
    with pytest.raises(UserError, match="public TLS"):
        imap.ReadOnlyIMAP("example.invalid", 993)


def test_imap_reads_peek_without_message_state_changes(monkeypatch):
    calls = []
    raw = b"Subject: Example\r\nFrom: sender@example.invalid\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nHello world"

    class Client:
        def __init__(self, *args):
            pass

        def login(self, *args):
            calls.append(("login",))

        def select(self, folder, readonly):
            calls.append(("select", folder, readonly))
            return "OK", []

        def uid(self, command, *args):
            calls.append((command, *args))
            return ("OK", [b"1 2"]) if command == "search" else ("OK", [(b"header", raw)])

        def shutdown(self):
            calls.append(("shutdown",))

    monkeypatch.setattr(imap, "ReadOnlyIMAP", Client)
    result = imap.read_mail(
        {"host": "example.invalid", "port": 993, "username": "user", "folder": "My notes"},
        "secret",
        SimpleNamespace(check=lambda: None, cancel=threading.Event()),
        limit=1,
    )
    assert len(result) == 1 and result[0]["uid"] == "2"
    assert ("select", '"My notes"', True) in calls
    assert any(call[0] == "fetch" and "BODY.PEEK" in call[2] for call in calls)
    assert not any(call[0] in {"store", "append", "close", "expunge"} for call in calls)


def test_cancelling_mail_read_closes_socket(monkeypatch):
    waiting = threading.Event()
    closed = threading.Event()
    cancel = threading.Event()

    class Socket:
        def shutdown(self, *args):
            closed.set()

        def close(self):
            closed.set()

    class Client:
        def __init__(self, *args):
            self.sock = Socket()

        def login(self, *args):
            pass

        def select(self, *args, **kwargs):
            return "OK", []

        def uid(self, command, *args):
            if command == "search":
                return "OK", [b"1"]
            waiting.set()
            assert closed.wait(3)
            raise OSError("Connection closed")

        def shutdown(self):
            closed.set()

    monkeypatch.setattr(imap, "ReadOnlyIMAP", Client)

    def check():
        if cancel.is_set():
            raise Cancelled()

    errors = []

    def work():
        try:
            imap.read_mail(
                {"host": "example.invalid", "port": 993, "username": "u", "folder": "INBOX"},
                "secret",
                SimpleNamespace(check=check, cancel=cancel),
            )
        except Exception as exc:
            errors.append(exc)

    worker = threading.Thread(target=work)
    worker.start()
    assert waiting.wait(2)
    cancel.set()
    worker.join(3)
    assert not worker.is_alive()
    assert len(errors) == 1 and isinstance(errors[0], Cancelled)


def test_large_mcp_response_is_labelled_as_a_partial_preview(mailbox):
    from servus.modules.connections.mcp_input import MCPInputs

    service, record, _ = mailbox
    config = {"kind": "mcp", "source_id": "server:read", "query": "{}"}
    service.store.put(
        "task", {"id": "task", "project_id": record["project_id"], "enabled": True, "input_sources": [config]}
    )
    service.store.put(
        "task_run",
        {
            "id": "run",
            "task_id": "task",
            "project_id": record["project_id"],
            "snapshot": {"model": {"id": "model"}},
        },
    )
    inputs = MCPInputs(service.store, SimpleNamespace(call=lambda *args: {"content": "x" * 30000}))
    inputs.available = lambda model: [{"source_id": "server:read", "name": "Read"}]
    value = inputs.task_input(
        config,
        record["project_id"],
        SimpleNamespace(record={"payload": {"run_id": "run"}}, check=lambda: None),
    )
    assert len(value["text"]) == 24000
    assert value["text"].startswith("Partial MCP response preview")
    assert value["sources"][0]["preview_only"] is True
    assert "partial preview" in value["sources"][0]["locator"]
