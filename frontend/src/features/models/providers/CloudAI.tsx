import {
  Ellipsis,
  KeyRound,
  ListChecks,
  MessageSquare,
  Plus,
  Power,
  RefreshCw,
  Unplug,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "../../../shared/api/client";
import { t } from "../../../shared/i18n";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog";
import { Menu } from "../../../shared/ui/Menu";
import { Modal } from "../../../shared/ui/Modal";
import { ConnectService } from "./ConnectService";
import { ProviderEditor } from "./ProviderEditor";
import type { ProviderConnection, ProviderUsage, Service } from "./types";
import "./providers.css";

const hints = (): Record<string, string> => ({
  openai: t("The makers of ChatGPT"),
  anthropic: t("The makers of Claude"),
  gemini: t("Google's models"),
  openrouter: t("Hundreds of models with one key"),
  groq: t("Very fast answers"),
  mistral: t("Models from Europe"),
  deepseek: t("Strong and low-priced"),
  ollama: t("Already runs on this computer"),
  "lm-studio": t("Already runs on this computer"),
});

const states = (): Record<ProviderConnection["status"], string> => ({
  connected: t("Ready"),
  disabled: t("Turned off"),
  needs_key: t("Needs your key again"),
  unverified: t("Not checked yet"),
});

/** Other companies' models, used with the person's own account. */
export function CloudAI({ onChat }: { onChat: () => void }) {
  const [services, setServices] = useState<Service[]>([]);
  const [connections, setConnections] = useState<ProviderConnection[]>([]);
  const [usage, setUsage] = useState<ProviderUsage[]>([]);
  const [systemVault, setSystemVault] = useState(false);
  const [connecting, setConnecting] = useState<Service | null>(null);
  const [editor, setEditor] = useState<ProviderConnection | "new" | null>(null);
  const [keyFor, setKeyFor] = useState<ProviderConnection | null>(null);
  const [removing, setRemoving] = useState<ProviderConnection | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    const [known, data, spent] = await Promise.all([
      api<Service[]>("/providers/services"),
      api<{
        connections: ProviderConnection[];
        vault: { system_available: boolean };
      }>("/providers"),
      api<ProviderUsage[]>("/providers/usage"),
    ]);
    setServices(known);
    setConnections(data.connections);
    setSystemVault(data.vault.system_available);
    setUsage(spent);
  }, []);
  useEffect(() => {
    void refresh().catch((e) => setError(errorMessage(e)));
  }, [refresh]);
  async function perform(id: string, action: () => Promise<unknown>) {
    setBusy(id);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      await refresh().catch(() => undefined);
      setBusy("");
    }
  }
  const chatWith = (connection: ProviderConnection) => {
    localStorage.setItem(
      "servus.text.model",
      `provider:${connection.id}:${encodeURIComponent(connection.models[0]?.id || "")}`,
    );
    onChat();
  };
  const reconnect = (connection: ProviderConnection) => {
    const service = services.find((s) => s.endpoint === connection.endpoint);
    if (service) setConnecting(service);
    else setKeyFor(connection);
  };
  const open = services.filter(
    (service) => !connections.some((c) => c.endpoint === service.endpoint),
  );
  return (
    <section aria-label={t("Cloud AI")}>
      {error && (
        <p className="error-inline" role="alert">
          {error}
        </p>
      )}
      {!!connections.length && (
        <ul className="cloud-connections">
          {connections.map((connection) => {
            const spent = usage
              .filter((row) => row.connection_id === connection.id)
              .reduce((total, row) => total + (row.cost_usd || 0), 0);
            return (
              <li key={connection.id}>
                <ServiceMark name={connection.name} />
                <div>
                  <strong>{connection.name}</strong>
                  <p data-state={connection.status}>
                    {busy === connection.id
                      ? t("Checking…")
                      : states()[connection.status]}
                    {connection.status === "connected" &&
                      `, ${
                        connection.models.length === 1
                          ? t("1 model")
                          : t("{count} models", {
                              count: connection.models.length,
                            })
                      }`}
                    {!!spent &&
                      `, ${t("about ${value0} used", { value0: spent.toFixed(2) })}`}
                  </p>
                  {connection.verification_error && (
                    <p className="error-text">
                      {connection.verification_error}
                    </p>
                  )}
                </div>
                {connection.status === "needs_key" ? (
                  <button
                    className="button primary"
                    onClick={() => reconnect(connection)}
                  >
                    <KeyRound size={16} />
                    {t("Paste key")}
                  </button>
                ) : (
                  <button
                    className="button secondary"
                    disabled={!connection.enabled || !connection.models.length}
                    aria-label={t("Chat with {value0}", {
                      value0: connection.name,
                    })}
                    onClick={() => chatWith(connection)}
                  >
                    <MessageSquare size={16} />
                    {t("Chat")}
                  </button>
                )}
                <Menu
                  className="icon-button"
                  label={t("Options for {value0}", { value0: connection.name })}
                  items={[
                    {
                      label: t("Choose models"),
                      icon: <ListChecks />,
                      onSelect: () => setEditor(connection),
                    },
                    {
                      label: t("Check again"),
                      icon: <RefreshCw />,
                      disabled: !connection.has_key || !!busy,
                      onSelect: () =>
                        void perform(connection.id, () =>
                          api(`/providers/${connection.id}/verify`, {}),
                        ),
                    },
                    {
                      label: t("Change key"),
                      icon: <KeyRound />,
                      onSelect: () => reconnect(connection),
                    },
                    {
                      label: connection.enabled ? t("Turn off") : t("Turn on"),
                      icon: <Power />,
                      disabled: !!busy,
                      onSelect: () =>
                        void perform(connection.id, () =>
                          api(
                            `/providers/${connection.id}/enabled`,
                            { enabled: !connection.enabled },
                            "PATCH",
                          ),
                        ),
                    },
                    {
                      label: t("Disconnect"),
                      icon: <Unplug />,
                      danger: true,
                      onSelect: () => setRemoving(connection),
                    },
                  ]}
                >
                  <Ellipsis size={19} />
                </Menu>
              </li>
            );
          })}
        </ul>
      )}
      <p className="muted cloud-intro">
        {t(
          "Have an account with one of these? Connect it with your key. What you write in those chats is sent to that company.",
        )}
      </p>
      <div className="tile-grid service-grid">
        {open.map((service) => (
          <button
            key={service.id}
            className="tile service-tile"
            onClick={() => setConnecting(service)}
          >
            <ServiceMark name={service.name} />
            <strong>{service.name}</strong>
            <span>{hints()[service.id]}</span>
          </button>
        ))}
        <button className="tile service-tile" onClick={() => setEditor("new")}>
          <span className="service-mark" aria-hidden="true">
            <Plus size={20} />
          </span>
          <strong>{t("Another service")}</strong>
          <span>{t("Any address that works like OpenAI's")}</span>
        </button>
      </div>
      {connecting && (
        <ConnectService
          service={connecting}
          systemVault={systemVault}
          onClose={() => setConnecting(null)}
          onConnected={() => void refresh()}
          onChat={chatWith}
        />
      )}
      {editor && (
        <ProviderEditor
          connection={editor === "new" ? undefined : editor}
          systemVault={systemVault}
          onClose={() => setEditor(null)}
          onSaved={(saved) => {
            const added = editor === "new";
            setEditor(null);
            void perform(saved.id, async () => {
              if (added)
                setEditor(
                  await api<ProviderConnection>(
                    `/providers/${saved.id}/verify`,
                    {},
                  ),
                );
            });
          }}
        />
      )}
      {keyFor && (
        <ReplaceKey
          connection={keyFor}
          storage={systemVault ? "system" : "session"}
          onClose={() => setKeyFor(null)}
          onSaved={() => {
            const saved = keyFor;
            setKeyFor(null);
            void perform(saved.id, () =>
              api(`/providers/${saved.id}/verify`, {}),
            );
          }}
        />
      )}
      {removing && (
        <ConfirmDialog
          title={t("Disconnect {name}?", { name: removing.name })}
          action={t("Disconnect")}
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await api(`/providers/${removing.id}/delete`, {
              confirmation: removing.name,
            });
            await refresh();
          }}
        >
          <p>{t("The key is deleted from this computer. Your chats stay.")}</p>
        </ConfirmDialog>
      )}
    </section>
  );
}

/** A plain letter instead of a company's logo. */
function ServiceMark({ name }: { name: string }) {
  return (
    <span className="service-mark" aria-hidden="true">
      {name.slice(0, 1)}
    </span>
  );
}

function ReplaceKey({
  connection,
  storage,
  onClose,
  onSaved,
}: {
  connection: ProviderConnection;
  storage: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [key, setKey] = useState("");
  const [error, setError] = useState("");
  return (
    <Modal
      title={t("New key for {name}", { name: connection.name })}
      onClose={onClose}
    >
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          void api(
            `/providers/${connection.id}/key`,
            { api_key: key, storage },
            "PUT",
          )
            .then(onSaved)
            .catch((e) => setError(errorMessage(e)));
        }}
      >
        <label>
          {t("API key")}
          <input
            type="password"
            autoComplete="off"
            autoFocus
            required
            value={key}
            onChange={(event) => setKey(event.target.value)}
          />
        </label>
        {error && (
          <p className="error-inline" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            {t("Cancel")}
          </button>
          <button className="button primary" disabled={!key.trim()}>
            {t("Save key")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
