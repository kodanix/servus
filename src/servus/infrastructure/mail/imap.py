"""Bounded, TLS-only mailbox reads with no message state changes."""

import base64
import email
import imaplib
import ipaddress
import re
import socket
import ssl
import threading
import time
from email import policy
from html import unescape

from servus.core.config import UserError

MAX_MESSAGE = 65536
MAX_SESSION = 2 * 1024 * 1024


class ReadOnlyIMAP(imaplib.IMAP4_SSL):
    def __init__(self, host, port):
        self.received = 0
        try:
            addresses = [entry[4][0] for entry in socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)]
            if not addresses or any(not ipaddress.ip_address(address).is_global for address in addresses):
                raise UserError("Mailbox connections require a public TLS mail server.")
        except OSError:
            raise UserError("The mailbox hostname could not be resolved.") from None
        self.pinned_address = addresses[0]
        super().__init__(host, port, ssl_context=ssl.create_default_context(), timeout=15)

    def _create_socket(self, timeout):
        sock = socket.create_connection((self.pinned_address, self.port), timeout)
        try:
            return self.ssl_context.wrap_socket(sock, server_hostname=self.host)
        except BaseException:
            sock.close()
            raise

    def read(self, size):
        if size > MAX_MESSAGE:
            raise UserError("A mailbox response exceeded the safe preview size.")
        if self.received + size > MAX_SESSION:
            raise UserError("The mailbox returned too much data. Choose a smaller mail folder.")
        result = super().read(size)
        self.received += len(result)
        return result

    def readline(self):
        line = self.file.readline(128 * 1024 + 1)
        if len(line) > 128 * 1024:
            raise UserError("The mailbox response was too large. Choose a smaller mail folder.")
        self.received += len(line)
        if self.received > MAX_SESSION:
            raise UserError("The mailbox returned too much data. Choose a smaller mail folder.")
        return line


def mailbox_name(value):
    """Modified UTF-7 mailbox names, quoted as one IMAP argument."""
    encoded = []
    pending = []

    def flush():
        if pending:
            encoded.append(
                "&"
                + base64.b64encode("".join(pending).encode("utf-16be")).decode().rstrip("=").replace("/", ",")
                + "-"
            )
            pending.clear()

    for char in value:
        if " " <= char <= "~":
            flush()
            encoded.append("&-" if char == "&" else char)
        else:
            pending.append(char)
    flush()
    return '"' + "".join(encoded).replace("\\", "\\\\").replace('"', '\\"') + '"'


def read_mail(config, password, context, limit=10):
    client = None
    finished = threading.Event()
    deadline = time.monotonic() + 60
    watcher = None
    timed_out = threading.Event()
    try:
        context.check()
        limit = min(20, max(1, int(limit)))
        client = ReadOnlyIMAP(config["host"], config["port"])

        def watch():
            while not finished.wait(0.1):
                cancelled = getattr(context, "cancel", None)
                expired = time.monotonic() >= deadline
                if expired or (cancelled and cancelled.is_set()):
                    if expired:
                        timed_out.set()
                    try:
                        client.sock.shutdown(socket.SHUT_RDWR)
                        client.sock.close()
                    except OSError:
                        pass
                    return

        watcher = threading.Thread(target=watch, name="servus-mail-cancel", daemon=True)
        watcher.start()
        context.check()
        client.login(config["username"], password)
        context.check()
        status, _ = client.select(mailbox_name(config["folder"]), readonly=True)
        if status != "OK":
            raise UserError("The mailbox folder is unavailable. Check the folder name.")
        status, data = client.uid("search", None, "ALL")
        if status != "OK":
            raise UserError("The mailbox did not return a message list.")
        rows = []
        for identity in ((data[0] if data else None) or b"").split()[-limit:]:
            context.check()
            if not identity.isdigit() or len(identity) > 10 or not 1 <= int(identity) <= 4294967295:
                continue
            status, fetched = client.uid("fetch", identity, f"(BODY.PEEK[]<0.{MAX_MESSAGE}>)")
            if status != "OK":
                continue
            raw = next(
                (
                    part[1]
                    for part in (fetched or [])
                    if isinstance(part, tuple) and isinstance(part[1], bytes)
                ),
                b"",
            )
            if len(raw) > MAX_MESSAGE:
                raise UserError("A mailbox preview exceeded its size limit.")
            message = email.message_from_bytes(raw, policy=policy.default)
            body = message.get_body(preferencelist=("plain", "html"))
            text = body.get_content() if body else ""
            if not isinstance(text, str):
                text = ""
            if body and body.get_content_type() == "text/html":
                text = unescape(re.sub(r"<[^>]+>", " ", text))
            rows.append(
                {
                    "uid": identity.decode(),
                    "subject": str(message.get("subject", ""))[:500],
                    "from": str(message.get("from", ""))[:500],
                    "date": str(message.get("date", ""))[:100],
                    "text": text[:8000],
                    "preview_only": True,
                }
            )
        context.check()
        return rows
    except (imaplib.IMAP4.error, OSError, ValueError, LookupError, RecursionError):
        context.check()
        if timed_out.is_set():
            raise UserError("The mailbox read exceeded its one-minute limit. Try a smaller folder.") from None
        raise UserError(
            "The mailbox could not be read. Check the server, app password and IMAP access in Connections."
        ) from None
    finally:
        finished.set()
        if watcher:
            watcher.join(timeout=0.3)
        if client:
            try:
                # No CLOSE command: it can expunge messages on some servers.
                client.shutdown()
            except Exception:
                pass
