"""Trust the certificates this computer trusts.

Antivirus programs, offices and schools often check secure connections with a certificate of
their own. Browsers accept it because the computer does. Python libraries only know the public
list they ship with, so searches, page reads and downloads would all fail there.
"""

import logging
import os
import ssl
from functools import lru_cache
from pathlib import Path

import certifi

logger = logging.getLogger(__name__)
SERVER_AUTH = "1.3.6.1.5.5.7.3.1"
VARIABLES = ("SSL_CERT_FILE", "REQUESTS_CA_BUNDLE", "CURL_CA_BUNDLE")
LINUX_BUNDLES = (
    "/etc/ssl/certs/ca-certificates.crt",
    "/etc/pki/tls/certs/ca-bundle.crt",
    "/etc/ssl/ca-bundle.pem",
    "/etc/ssl/cert.pem",
)


def computer_certificates():
    """The computer's own list, as PEM text."""
    if hasattr(ssl, "enum_certificates"):
        found = set()
        for store in ("ROOT", "CA"):
            for data, encoding, trust in ssl.enum_certificates(store):
                if encoding == "x509_asn" and (trust is True or SERVER_AUTH in trust):
                    found.add(ssl.DER_cert_to_PEM_cert(data))
        return "\n".join(sorted(found))
    chosen = next((os.environ[name] for name in VARIABLES if os.environ.get(name)), None)
    for path in (chosen, *LINUX_BUNDLES):
        if path and Path(path).is_file():
            return Path(path).read_text(encoding="utf-8", errors="replace")
    return ""


def use_computer_certificates(data_dir):
    """Write one list for every library and every process Servus starts."""
    try:
        bundle = Path(data_dir) / "certificates.pem"
        text = Path(certifi.where()).read_text(encoding="utf-8") + "\n" + computer_certificates()
        partial = bundle.with_suffix(".tmp")
        partial.write_text(text, encoding="utf-8")
        # A certificate that OpenSSL cannot read must not take every connection down with it.
        ssl.create_default_context(cafile=partial)
        partial.replace(bundle)
    except (OSError, ssl.SSLError) as exc:
        logger.warning("Using only the public certificate list: %s", type(exc).__name__)
        return
    for name in VARIABLES:
        os.environ[name] = str(bundle)


@lru_cache(maxsize=1)
def secure_context():
    """For clients that ignore the environment on purpose, so no proxy setting reaches them."""
    return ssl.create_default_context(cafile=os.environ.get("SSL_CERT_FILE") or certifi.where())
