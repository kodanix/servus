import ssl

import certifi

from servus.infrastructure.web import trust


def test_computer_certificates_are_added_to_the_public_list(tmp_path, monkeypatch):
    own = trust.Path(certifi.where()).read_text().split("-----END CERTIFICATE-----")[0]
    extra = tmp_path / "antivirus.pem"
    extra.write_text(own + "-----END CERTIFICATE-----\n")
    for name in trust.VARIABLES:
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("SSL_CERT_FILE", str(extra))
    trust.use_computer_certificates(tmp_path)
    bundle = tmp_path / "certificates.pem"
    assert extra.read_text() in bundle.read_text()
    assert {trust.os.environ[name] for name in trust.VARIABLES} == {str(bundle)}
    trust.secure_context.cache_clear()
    assert trust.secure_context().verify_mode == ssl.CERT_REQUIRED
    trust.secure_context.cache_clear()


def test_unreadable_computer_certificates_keep_the_public_list(tmp_path, monkeypatch):
    monkeypatch.setattr(
        trust,
        "computer_certificates",
        lambda: "-----BEGIN CERTIFICATE-----\nbroken\n-----END CERTIFICATE-----",
    )
    monkeypatch.delenv("SSL_CERT_FILE", raising=False)
    trust.use_computer_certificates(tmp_path)
    assert "SSL_CERT_FILE" not in trust.os.environ
    assert not (tmp_path / "certificates.pem").exists()
