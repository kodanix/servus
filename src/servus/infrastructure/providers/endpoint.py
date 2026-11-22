"""Endpoint identity and origin-bound authorization."""

import ipaddress
import socket
from urllib.parse import urlsplit, urlunsplit

from servus.core.config import UserError


def validate_endpoint(kind, endpoint, local=False, *, resolve=True):
    if kind == "openai":
        if endpoint.rstrip("/") != "https://api.openai.com/v1" or local:
            raise UserError("OpenAI connections use https://api.openai.com/v1.")
        return "https://api.openai.com/v1"
    try:
        url = urlsplit(endpoint.strip())
        port = url.port
    except ValueError:
        raise UserError("Enter a valid provider API address.") from None
    if (
        url.scheme not in {"http", "https"}
        or not url.hostname
        or url.username
        or url.password
        or url.query
        or url.fragment
    ):
        raise UserError("Use an API base URL without credentials, query parameters or fragments.")
    hostname = url.hostname.lower()
    if local:
        # Loopback literal only: there is no DNS rebinding surface for local connections.
        try:
            address = ipaddress.ip_address(hostname)
        except ValueError:
            raise UserError("Local API endpoints must use 127.0.0.1 or ::1, not a hostname.") from None
        if not address.is_loopback:
            raise UserError("Local API connections are restricted to this computer's loopback address.")
    else:
        if url.scheme != "https":
            raise UserError("Remote API connections require HTTPS.")
        if resolve:
            try:
                addresses = {
                    ipaddress.ip_address(info[4][0])
                    for info in socket.getaddrinfo(hostname, port or 443, type=socket.SOCK_STREAM)
                }
            except (OSError, ValueError):
                raise UserError("The provider hostname could not be resolved.") from None
            if not addresses or any(not address.is_global for address in addresses):
                raise UserError(
                    "Remote API endpoints cannot use private, loopback or metadata-service addresses."
                )
    if ".." in url.path.split("/") or "\\" in endpoint or any(ord(c) < 32 for c in endpoint):
        raise UserError("The provider API address contains an invalid path.")
    return urlunsplit((url.scheme, url.netloc.lower(), url.path.rstrip("/"), "", ""))
