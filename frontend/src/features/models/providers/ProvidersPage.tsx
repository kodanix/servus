import { t } from "../../../shared/i18n";
import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Cloud,
  KeyRound,
  LoaderCircle,
  Plus,
  Settings2,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { api, errorMessage } from "../../../shared/api/client";
import { Modal } from "../../../shared/ui/Modal";
import { Select } from "../../../shared/ui/Select";
import { ProviderEditor } from "./ProviderEditor";
import type { ProviderConnection, ProviderUsage } from "./types";
import "./providers.css";

export function ProvidersPage() {
  const [connections, setConnections] = useState<ProviderConnection[]>([]);
  const [usage, setUsage] = useState<ProviderUsage[]>([]);
  const [systemVault, setSystemVault] = useState(false);
  const [editor, setEditor] = useState<ProviderConnection | "new" | null>(null);
  const [keyFor, setKeyFor] = useState<ProviderConnection | null>(null);
  const [deleteFor, setDeleteFor] = useState<ProviderConnection | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [key, setKey] = useState("");
  const [storage, setStorage] = useState("session");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loaded, setLoaded] = useState(false);
  const refresh = useCallback(async () => {
    const [data, nextUsage] = await Promise.all([
      api<{
        connections: ProviderConnection[];
        vault: { system_available: boolean };
      }>("/providers"),
      api<ProviderUsage[]>("/providers/usage"),
    ]);
    setConnections(data.connections);
    setSystemVault(data.vault.system_available);
    setUsage(nextUsage);
    setLoaded(true);
  }, []);
  useEffect(() => {
    void refresh().catch((e) => setError(errorMessage(e)));
  }, [refresh]);
  async function perform(id: string, action: () => Promise<void>) {
    setBusy(id);
    setError("");
    setNotice("");
    try {
      await action();
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy("");
    }
  }
  async function saved(connection: ProviderConnection) {
    setEditor(null);
    await refresh();
    if (!connection.last_verified_at)
      await perform(connection.id, async () => {
        const verified = await api<ProviderConnection>(
          `/providers/${connection.id}/verify`,
          {},
        );
        setNotice(t("Connection verified. Choose the models you want to use."));
        setEditor(verified);
      });
    else setNotice(t("Models saved. Open Chat and choose an API model."));
  }
  return (
    <section className="providers-page" aria-label={t("API providers")}>
      <div className="providers-heading">
        <div>
          <p className="eyebrow">{t("OPTIONAL CONNECTIONS")}</p>
          <h2>{t("Bring your own API")}</h2>
          <p className="muted">
            {t(
              "Use a provider's models with your own account. Your local library stays available.",
            )}
          </p>
        </div>
        <button
          className="button primary"
          disabled={!!busy}
          onClick={() => setEditor("new")}
        >
          <Plus size={16} />
          {t("Add connection")}
        </button>
      </div>
      <ol className="provider-steps" aria-label={t("Connection setup")}>
        <li>
          <span>1</span>
          {t("Connect your account")}
        </li>
        <li>
          <span>2</span>
          {t("Choose models")}
        </li>
        <li>
          <span>3</span>
          {t("Start chatting")}
        </li>
      </ol>
      <div className="provider-privacy">
        <ShieldCheck size={19} />
        <p>
          {t(
            "Keys stay in your system credential store or this session's memory. API chats send selected messages and tool results to the provider; charges and provider terms apply.",
          )}
        </p>
      </div>
      {error && (
        <div className="error-inline" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <p className="provider-notice" role="status">
          <Check size={16} />
          {notice}
        </p>
      )}
      {!loaded && !error && (
        <p className="muted">{t("Loading connections…")}</p>
      )}
      {loaded && !connections.length && (
        <div className="provider-empty">
          <Cloud size={32} />
          <h3>{t("Your models, with more options")}</h3>
          <p>
            {t(
              "Connect OpenAI or a compatible API, then choose it from the Chat model picker. No connection is required for local models.",
            )}
          </p>
          <button className="button secondary" onClick={() => setEditor("new")}>
            {t("Add your first connection")}
          </button>
        </div>
      )}
      <div className="provider-cards">
        {connections.map((connection) => {
          const entries = usage.filter(
            (r) => r.connection_id === connection.id,
          );
          const cost = entries.reduce(
            (total, r) => total + (r.cost_usd || 0),
            0,
          );
          const unknown = entries.filter(
            (r) =>
              r.status.includes("unknown") ||
              (r.status === "completed" && r.cost_usd == null),
          ).length;
          return (
            <article className="provider-card" key={connection.id}>
              <header>
                <div className="provider-icon">
                  <Cloud size={21} />
                </div>
                <div>
                  <h3>{connection.name}</h3>
                  <p>
                    {connection.kind === "openai"
                      ? t("OpenAI")
                      : t("Compatible API")}{" "}
                    · {connection.models.length}{" "}
                    {connection.models.length === 1 ? t("model") : t("models")}
                  </p>
                </div>
                <span className={`provider-status ${connection.status}`}>
                  {
                    {
                      connected: "Connected",
                      disabled: "Off",
                      needs_key: t("Needs key"),
                      unverified: t("Verify connection"),
                    }[connection.status]
                  }
                </span>
              </header>
              <p className="provider-endpoint" title={connection.endpoint}>
                {connection.endpoint}
              </p>
              <div className="provider-model-tags">
                {connection.models.slice(0, 4).map((m) => (
                  <span key={m.id}>{m.name || m.id}</span>
                ))}
                {connection.models.length > 4 && (
                  <span>+{connection.models.length - 4}</span>
                )}
              </div>
              <p className="provider-key-line">
                <KeyRound size={14} />
                {connection.has_key
                  ? connection.storage === "system"
                    ? t("Key saved in system storage")
                    : t("Key available until Servus restarts")
                  : t("Reconnect with your API key")}
              </p>
              {connection.verification_error && (
                <p className="field-hint">{connection.verification_error}</p>
              )}
              <div className="provider-card-actions">
                <button
                  className="button secondary"
                  disabled={!!busy || !connection.has_key}
                  onClick={() =>
                    void perform(connection.id, async () => {
                      const verified = await api<ProviderConnection>(
                        `/providers/${connection.id}/verify`,
                        {},
                      );
                      setEditor(verified);
                      setNotice(t("Verified without generating a reply."));
                    })
                  }
                >
                  {busy === connection.id ? (
                    <LoaderCircle size={15} className="spin" />
                  ) : (
                    <Check size={15} />
                  )}
                  {t("Verify")}
                </button>
                <button
                  className="button secondary"
                  disabled={!!busy}
                  onClick={() => setEditor(connection)}
                >
                  <Settings2 size={15} />
                  {t("Models")}
                </button>
                <button
                  className="text-button"
                  disabled={!!busy}
                  onClick={() => {
                    setError("");
                    setKey("");
                    setStorage(systemVault ? "system" : "session");
                    setKeyFor(connection);
                  }}
                >
                  {connection.has_key ? t("Replace key") : t("Connect key")}
                </button>
              </div>
              <details className="provider-options">
                <summary>{t("Usage and connection options")}</summary>
                <p>
                  {entries.length}
                  {t(" recorded requests ·")}{" "}
                  {cost
                    ? t("${value0} calculated usage", {
                        value0: cost.toFixed(4),
                      })
                    : t("No calculated cost yet")}
                  {unknown
                    ? t(" · {value0} with unconfirmed cost", {
                        value0: unknown,
                      })
                    : ""}
                </p>
                <p className="field-hint">
                  {t(
                    "Recent local estimates, not the provider bill. Missing usage and uncertain requests are never treated as free.",
                  )}
                </p>
                <div className="provider-card-actions">
                  <button
                    className="button secondary"
                    disabled={!!busy}
                    onClick={() =>
                      void perform(connection.id, async () => {
                        await api(
                          `/providers/${connection.id}/enabled`,
                          { enabled: !connection.enabled },
                          "PATCH",
                        );
                      })
                    }
                  >
                    {connection.enabled ? t("Turn off") : t("Turn on")}
                  </button>
                  <button
                    className="text-button"
                    disabled={!!busy || !connection.has_key}
                    onClick={() =>
                      void perform(connection.id, async () => {
                        await api(
                          `/providers/${connection.id}/key`,
                          undefined,
                          "DELETE",
                        );
                      })
                    }
                  >
                    {t("Forget key")}
                  </button>
                  <button
                    className="text-button danger"
                    disabled={!!busy}
                    onClick={() => {
                      setError("");
                      setConfirmation("");
                      setDeleteFor(connection);
                    }}
                  >
                    <Trash2 size={14} />
                    {t("Remove connection")}
                  </button>
                </div>
              </details>
            </article>
          );
        })}
      </div>
      {editor && (
        <ProviderEditor
          connection={editor === "new" ? undefined : editor}
          systemVault={systemVault}
          onClose={() => setEditor(null)}
          onSaved={(c) => void saved(c).catch((e) => setError(errorMessage(e)))}
        />
      )}
      {keyFor && (
        <Modal
          title={t("Connect {value0}", { value0: keyFor.name })}
          onClose={() => {
            if (!busy) {
              setKeyFor(null);
              setKey("");
            }
          }}
        >
          <form
            className="provider-form"
            onSubmit={(e) => {
              e.preventDefault();
              void perform(keyFor.id, async () => {
                await api(
                  `/providers/${keyFor.id}/key`,
                  { api_key: key, storage },
                  "PUT",
                );
                setKey("");
                setKeyFor(null);
                setNotice(
                  t("New key saved. Verify the connection when ready."),
                );
              });
            }}
          >
            <label>
              {t("New API key")}
              <input
                aria-label={t("Replacement API key")}
                type="password"
                autoComplete="off"
                required
                maxLength={4096}
                value={key}
                onChange={(e) => setKey(e.target.value)}
              />
            </label>
            <label>
              {t("Remember key")}
              <Select
                aria-label={t("Replacement key storage")}
                value={storage}
                onValueChange={setStorage}
              >
                <option value="system" disabled={!systemVault}>
                  {t("System credential store")}
                </option>
                <option value="session">{t("This session only")}</option>
              </Select>
            </label>
            <p className="field-hint">
              {t("The saved key cannot be viewed or exported.")}
            </p>
            {error && (
              <p role="alert" className="error-inline">
                {error}
              </p>
            )}
            <button className="button primary" disabled={!!busy || !key.trim()}>
              {t("Save key")}
            </button>
          </form>
        </Modal>
      )}
      {deleteFor && (
        <Modal
          title={t("Remove API connection")}
          onClose={() => !busy && setDeleteFor(null)}
        >
          <p>
            {t("Remove ")}
            <strong>{deleteFor.name}</strong>
            {t(
              " and its saved key. Existing chats and usage records are kept.",
            )}
          </p>
          <label className="provider-form">
            {t("Type the connection name")}
            <input
              aria-label={t("Confirm connection name")}
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
            />
          </label>
          {error && (
            <p role="alert" className="error-inline">
              {error}
            </p>
          )}
          <div className="modal-actions">
            <button
              className="button secondary"
              disabled={!!busy}
              onClick={() => setDeleteFor(null)}
            >
              {t("Cancel")}
            </button>
            <button
              className="button danger"
              disabled={!!busy || confirmation !== deleteFor.name}
              onClick={() =>
                void perform(deleteFor.id, async () => {
                  await api(`/providers/${deleteFor.id}/delete`, {
                    confirmation,
                  });
                  setDeleteFor(null);
                })
              }
            >
              {t("Remove connection")}
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
