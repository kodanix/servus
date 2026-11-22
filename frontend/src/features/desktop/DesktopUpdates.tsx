import { serverText } from "../../shared/i18n/messages";
import { t } from "../../shared/i18n";
import { useEffect, useState } from "react";
import { errorMessage } from "../../shared/api/client";
import type { DesktopStatus } from "./bridge";
import "./desktop.css";

export function DesktopUpdates() {
  const [status, setStatus] = useState<DesktopStatus | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const bridge = window.servusDesktop;
  useEffect(() => {
    if (!bridge) return;
    void bridge
      .status()
      .then(setStatus)
      .catch((e) => setError(errorMessage(e)));
    return bridge.onStatus(setStatus);
  }, [bridge]);
  if (!bridge || !status) return null;
  const update = status.update;
  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="desktop-updates" aria-label={t("Application updates")}>
      <h3>
        {t("Servus ")}
        {status.version}
      </h3>
      <p role="status">{serverText(update.message)}</p>
      {update.phase === "downloading" && (
        <progress
          aria-label={t("Update download")}
          max={100}
          value={update.progress}
        />
      )}
      <label className="desktop-toggle">
        <input
          type="checkbox"
          checked={update.automatic}
          disabled={busy}
          onChange={(e) =>
            void run(() => bridge.automaticUpdates(e.target.checked))
          }
        />
        {t("Download updates automatically and install when I close Servus")}
      </label>
      <div className="desktop-actions">
        <button
          className="button primary"
          disabled={
            busy ||
            ["development", "checking", "downloading", "installing"].includes(
              update.phase,
            )
          }
          onClick={() =>
            void run(() =>
              update.phase === "ready"
                ? bridge.installUpdate()
                : bridge.checkUpdates(),
            )
          }
        >
          {update.phase === "ready"
            ? t("Restart and update")
            : update.phase === "available"
              ? t("Download update")
              : t("Check for updates")}
        </button>
        <button
          className="button secondary"
          onClick={() => void run(bridge.openData)}
        >
          {t("Open data folder")}
        </button>
      </div>
      {error && (
        <p role="alert" className="error-inline">
          {error}
        </p>
      )}
    </section>
  );
}
