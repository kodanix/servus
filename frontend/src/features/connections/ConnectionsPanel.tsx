import { useEffect, useState } from "react";
import { Mail, ShieldCheck } from "lucide-react";
import { api, errorMessage } from "../../shared/api/client";
import { t } from "../../shared/i18n";
import { Select } from "../../shared/ui/Select";
import { Modal } from "../../shared/ui/Modal";
import "../repositories/repositories.css";

type Connection = {
  id: string;
  name: string;
  host: string;
  username: string;
  folder: string;
  enabled: boolean;
  has_secret: boolean;
};
export function ConnectionsPanel({
  projectId,
  onTasks,
}: {
  projectId: string;
  onTasks: () => void;
}) {
  const [items, setItems] = useState<Connection[]>([]);
  const [name, setName] = useState("");
  const [host, setHost] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [folder, setFolder] = useState("INBOX");
  const [storage, setStorage] = useState("session");
  const [secure, setSecure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [removing, setRemoving] = useState<Connection | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const refresh = async () =>
    setItems(await api(`/connections?project_id=${projectId}`));
  useEffect(() => {
    void refresh().catch((e) => setError(errorMessage(e)));
    void api<{ credentials: { system_available: boolean } }>(
      "/connections/capabilities",
    )
      .then((value) => setSecure(value.credentials.system_available))
      .catch((e) => setError(errorMessage(e)));
  }, [projectId]);
  async function action(fn: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="repository-panel">
      <header>
        <div>
          <p className="eyebrow">{t("PROJECT CONNECTIONS")}</p>
          <h2>{t("Bring your own inputs")}</h2>
          <p>
            {t(
              "Read selected mailbox messages in a saved task. Servus does not send, delete or mark messages as read.",
            )}
          </p>
        </div>
        <Mail size={28} />
      </header>
      <div className="repository-toolbar">
        <ShieldCheck size={17} />
        <span>{t("Read-only · TLS · scoped to this project")}</span>
        <button className="button secondary" onClick={onTasks}>
          {t("Use in a task")}
        </button>
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {items.map((item) => (
        <article className="ops-card" key={item.id}>
          <h3>{item.name}</h3>
          <p>
            {item.username} · {item.host} · {item.folder}
          </p>
          <div className="repository-toolbar">
            <span>
              {item.has_secret
                ? t("Credential available")
                : t("Reconnect required")}
            </span>
            <button
              className="button secondary"
              disabled={busy}
              onClick={() =>
                void action(() =>
                  api(
                    `/connections/${item.id}`,
                    { enabled: !item.enabled },
                    "PATCH",
                  ),
                )
              }
            >
              {item.enabled ? t("Turn off") : t("Turn on")}
            </button>
            <button
              className="button secondary"
              disabled={busy || !item.enabled || !item.has_secret}
              onClick={() =>
                void action(async () => {
                  await api(`/connections/${item.id}/test`, {});
                  setNotice(
                    t(
                      "Connection check queued. Follow its result in the task indicator.",
                    ),
                  );
                })
              }
            >
              {t("Test connection")}
            </button>
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => {
                setRemoving(item);
                setConfirmation("");
              }}
            >
              {t("Remove")}
            </button>
          </div>
        </article>
      ))}
      <details className="ops-card" open={!items.length}>
        <summary>{t("Connect a mailbox")}</summary>
        <p className="field-hint">
          {t(
            "Use your mail provider's IMAP server and app password. Some providers require enabling IMAP or an app password first. This connection reads the newest 20 messages at most, without attachments.",
          )}
        </p>
        <form
          className="ops-form"
          onSubmit={(e) => {
            e.preventDefault();
            void action(async () => {
              await api("/connections", {
                project_id: projectId,
                name,
                host,
                username,
                password,
                folder,
                storage,
              });
              setPassword("");
              setName("");
              setNotice(
                t("Connection saved. Test it, then choose it as a task input."),
              );
            });
          }}
        >
          <label>
            {t("Name")}
            <input
              required
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            {t("IMAP server")}
            <input
              required
              value={host}
              placeholder="imap.example.com"
              onChange={(e) => setHost(e.target.value)}
            />
          </label>
          <label>
            {t("Email or username")}
            <input
              required
              autoComplete="off"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </label>
          <label>
            {t("App password")}
            <input
              required
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <label>
            {t("Mail folder")}
            <input
              required
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
            />
          </label>
          <label>
            {t("Credential storage")}
            <Select value={storage} onValueChange={setStorage}>
              <option value="session">{t("Until Servus closes")}</option>
              <option value="system" disabled={!secure}>
                {t("Operating system credential store")}
              </option>
            </Select>
          </label>
          <button className="button primary" disabled={busy}>
            {t("Save connection")}
          </button>
        </form>
      </details>
      {removing && (
        <Modal title={t("Remove connection")} onClose={() => setRemoving(null)}>
          <p>
            {t(
              "Type the connection name to remove its definition and credential.",
            )}
            : <strong>{removing.name}</strong>
          </p>
          <input
            aria-label={t("Connection name confirmation")}
            value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)}
          />
          <button
            className="button danger"
            disabled={busy || confirmation !== removing.name}
            onClick={() =>
              void action(async () => {
                await api(
                  `/connections/${removing.id}`,
                  { confirmation },
                  "DELETE",
                );
                setRemoving(null);
              })
            }
          >
            {t("Permanently remove")}
          </button>
        </Modal>
      )}
    </section>
  );
}
