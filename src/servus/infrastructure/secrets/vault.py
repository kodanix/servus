"""Allowlisted OS keyring with an explicit memory-only mode."""

import threading

from servus.core.config import UserError
from servus.core.identity import uid

SECURE_BACKENDS = {
    "keyring.backends.Windows.WinVaultKeyring",
    "keyring.backends.macOS.Keyring",
    "keyring.backends.SecretService.Keyring",
    "keyring.backends.kwallet.DBusKeyring",
    "keyring.backends.kwallet.DBusKeyringKWallet4",
    "keyring.backends.kwallet.DBusKeyringKWallet5",
}


class CredentialVault:
    def __init__(self, namespace, backend=None):
        self.namespace = "Servus/" + namespace
        self.memory = {}
        self.lock = threading.RLock()
        self.backend = backend
        if backend is None:
            try:
                import keyring

                candidate = keyring.get_keyring()
                name = type(candidate).__module__ + "." + type(candidate).__name__
                if name in SECURE_BACKENDS:
                    self.backend = candidate
            except Exception:
                self.backend = None

    def status(self):
        return {"system_available": self.backend is not None, "session_available": True}

    def save(self, key, mode):
        reference = uid()
        with self.lock:
            if mode == "session":
                self.memory[reference] = key
            elif mode == "system" and self.backend:
                try:
                    self.backend.set_password(self.namespace, reference, key)
                except Exception:
                    raise UserError(
                        "The system credential store is locked or unavailable. Unlock it or choose session-only storage."
                    ) from None
            else:
                raise UserError(
                    "Secure system storage is unavailable. Choose session-only storage; no key will be saved to disk."
                )
        return reference

    def get(self, reference, mode):
        with self.lock:
            if mode == "session":
                value = self.memory.get(reference)
            elif self.backend:
                try:
                    value = self.backend.get_password(self.namespace, reference)
                except Exception:
                    raise UserError(
                        "Unlock the system credential store or reconnect this provider."
                    ) from None
            else:
                value = None
        if not value:
            raise UserError("This provider needs an API key. Open Models > Providers to reconnect it.")
        return value

    def has(self, reference, mode):
        if not reference:
            return False
        try:
            return bool(self.get(reference, mode))
        except UserError:
            return False

    def delete(self, reference, mode):
        if not reference:
            return
        with self.lock:
            if mode == "session":
                self.memory.pop(reference, None)
            elif self.backend:
                try:
                    if self.backend.get_password(self.namespace, reference) is not None:
                        self.backend.delete_password(self.namespace, reference)
                except Exception:
                    raise UserError(
                        "The key could not be removed from system storage. Unlock the credential store and retry."
                    ) from None
            else:
                raise UserError(
                    "The system credential store is unavailable. Unlock it before removing this saved key."
                )

    def close(self):
        with self.lock:
            self.memory.clear()
