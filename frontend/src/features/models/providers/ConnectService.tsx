import { Check, ExternalLink, KeyRound, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { api, errorMessage } from "../../../shared/api/client";
import { t } from "../../../shared/i18n";
import { Modal } from "../../../shared/ui/Modal";
import type { ProviderConnection, Service } from "./types";

/** Paste a key, press Connect. The address, the models and their limits are filled in for you. */
export function ConnectService({
  service,
  systemVault,
  onClose,
  onConnected,
  onChat,
}: {
  service: Service;
  systemVault: boolean;
  onClose: () => void;
  onConnected: () => void;
  onChat: (connection: ProviderConnection) => void;
}) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [connected, setConnected] = useState<ProviderConnection | null>(null);
  const local = !service.key_page;
  async function connect() {
    setBusy(true);
    setError("");
    try {
      setConnected(
        await api<ProviderConnection>("/providers/connect", {
          service: service.id,
          api_key: key,
        }),
      );
      setKey("");
      onConnected();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  if (connected)
    return (
      <Modal
        title={t("{name} is connected", { name: service.name })}
        onClose={onClose}
      >
        <div className="service-connected">
          <span className="service-connected-mark" aria-hidden="true">
            <Check size={34} strokeWidth={2.6} />
          </span>
          <p>
            {t("{count} models are ready. Pick one above any chat.", {
              count: connected.models.length,
            })}
          </p>
        </div>
        <div className="modal-actions">
          <button className="button secondary" onClick={onClose}>
            {t("Done")}
          </button>
          <button
            className="button primary"
            autoFocus
            onClick={() => onChat(connected)}
          >
            {t("Start a chat")}
          </button>
        </div>
      </Modal>
    );
  return (
    <Modal
      title={t("Connect {name}", { name: service.name })}
      onClose={() => !busy && onClose()}
    >
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void connect();
        }}
      >
        {local ? (
          <p className="muted">
            {t(
              "Start {name} on this computer first. Servus then finds its models by itself.",
              { name: service.name },
            )}
          </p>
        ) : (
          <>
            <ol className="service-steps">
              <li>
                {t("Open your {name} account and create a key.", {
                  name: service.name,
                })}
                <a
                  className="button secondary small"
                  href={service.key_page!}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink size={15} />
                  {t("Get a key")}
                </a>
              </li>
              <li>{t("Copy it and paste it here.")}</li>
            </ol>
            <label>
              {t("API key")}
              <input
                type="password"
                autoComplete="off"
                autoFocus
                required
                maxLength={4096}
                spellCheck={false}
                value={key}
                onChange={(event) => setKey(event.target.value)}
              />
            </label>
            <p className="field-hint service-key-hint">
              <KeyRound size={15} />
              {systemVault
                ? t(
                    "Kept in this computer's password store. The service charges your account for what you use.",
                  )
                : t(
                    "This computer has no password store, so you paste the key again after a restart. The service charges your account for what you use.",
                  )}
            </p>
          </>
        )}
        {error && (
          <p className="error-inline" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={onClose}
          >
            {t("Cancel")}
          </button>
          <button
            className="button primary"
            disabled={busy || (!local && !key.trim())}
          >
            {busy && <LoaderCircle size={16} className="spin" />}
            {busy ? t("Checking…") : t("Connect")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
