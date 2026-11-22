"""Authenticated loopback proxy with DNS-pinned public destination connections."""

import base64
import ipaddress
import secrets
import select
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit, urlunsplit

from servus.core.config import UserError


class PublicNetwork:
    def __init__(self, *, test_hosts=()):
        # Only injected by in-process tests; there is no HTTP/environment bypass.
        self.test_hosts = set(test_hosts)

    def url(self, value):
        try:
            url = urlsplit(value.strip())
            port = url.port
            if (
                url.scheme not in {"http", "https"}
                or not url.hostname
                or url.username
                or url.password
                or "\\" in value
                or any(ord(c) < 32 for c in value)
                or len(value) > 4096
            ):
                raise ValueError()
            if port is not None and not 1 <= port <= 65535:
                raise ValueError()
            return urlunsplit((url.scheme, url.netloc, url.path or "/", url.query, ""))
        except ValueError:
            raise UserError("Use a public HTTP or HTTPS URL without embedded credentials.") from None

    def addresses(self, host, port):
        try:
            addresses = sorted({row[4][0] for row in socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)})
            if not addresses:
                raise OSError()
            if host not in self.test_hosts:
                for value in addresses:
                    address = ipaddress.ip_address(value)
                    if not address.is_global or address.is_multicast or address.is_reserved:
                        raise UserError(
                            "Web tools cannot access local, private or metadata-service addresses."
                        )
            return addresses
        except OSError:
            raise UserError("The website address could not be resolved.") from None

    def validate(self, value):
        url = self.url(value)
        parsed = urlsplit(url)
        self.addresses(parsed.hostname, parsed.port or (443 if parsed.scheme == "https" else 80))
        return url


class GuardedProxy:
    def __init__(self, policy=None):
        self.policy = policy or PublicNetwork()
        self.token = secrets.token_urlsafe(32)
        self.lock = threading.Lock()
        self.server = None
        self.stopped = threading.Event()
        self.slots = threading.BoundedSemaphore(32)

    def start(self):
        with self.lock:
            if self.server:
                return
            owner = self
            expected = "Basic " + base64.b64encode(f"servus:{self.token}".encode()).decode()

            class ProxyHandler(BaseHTTPRequestHandler):
                protocol_version = "HTTP/1.1"

                def log_message(self, *_args):
                    pass  # URLs can contain personal queries; never log them here.

                def do_CONNECT(self):
                    self.forward(True)

                def do_GET(self):
                    self.forward(False)

                do_POST = do_PUT = do_PATCH = do_DELETE = do_HEAD = do_OPTIONS = do_GET

                def forward(self, tunnel):
                    self.close_connection = True
                    if self.headers.get("Proxy-Authorization") != expected:
                        self.send_response(407)
                        self.send_header("Proxy-Authenticate", 'Basic realm="Servus"')
                        self.send_header("Content-Length", "0")
                        self.end_headers()
                        return
                    if not owner.slots.acquire(blocking=False):
                        self.send_error(503)
                        return
                    try:
                        target = owner.policy.url("https://" + self.path if tunnel else self.path)
                        parsed = urlsplit(target)
                        port = parsed.port or (443 if parsed.scheme == "https" else 80)
                        addresses = owner.policy.addresses(parsed.hostname, port)
                        # Connect to the validated numeric address, never resolve the host again.
                        with socket.create_connection((addresses[0], port), timeout=15) as upstream:
                            if tunnel:
                                self.send_response(200, "Connection established")
                                self.end_headers()
                            else:
                                path = urlunsplit(("", "", parsed.path or "/", parsed.query, ""))
                                headers = [
                                    (k, v)
                                    for k, v in self.headers.items()
                                    if k.lower()
                                    not in {"proxy-authorization", "proxy-connection", "host", "connection"}
                                ]
                                head = f"{self.command} {path} HTTP/1.1\r\nHost: {parsed.netloc}\r\nConnection: close\r\n"
                                head += "".join(f"{k}: {v}\r\n" for k, v in headers) + "\r\n"
                                upstream.sendall(head.encode("latin-1"))
                            self.connection.settimeout(15)
                            last = time.monotonic()
                            while not owner.stopped.is_set() and time.monotonic() - last < 45:
                                readable, _, _ = select.select([self.connection, upstream], [], [], 0.5)
                                for source in readable:
                                    data = source.recv(65536)
                                    if not data:
                                        return
                                    (upstream if source is self.connection else self.connection).sendall(data)
                                    last = time.monotonic()
                    except (OSError, UserError, ValueError):
                        try:
                            self.send_error(403, "Public destination unavailable or blocked")
                        except OSError:
                            pass
                    finally:
                        owner.slots.release()

            # No buffering ahead of the socket relay (important for POST bodies).
            ProxyHandler.rbufsize = 0
            self.server = ThreadingHTTPServer(("127.0.0.1", 0), ProxyHandler)
            self.server.daemon_threads = True
            self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
            self.thread.start()

    @property
    def url(self):
        self.start()
        return f"http://servus:{self.token}@127.0.0.1:{self.server.server_port}"

    @property
    def browser_options(self):
        self.start()
        return {
            "server": f"http://127.0.0.1:{self.server.server_port}",
            "username": "servus",
            "password": self.token,
            "bypass": "<-loopback>",
        }

    def close(self):
        self.stopped.set()
        if self.server:
            self.server.shutdown()
            self.server.server_close()
            self.thread.join(2)
