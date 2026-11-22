import { t } from "../../shared/i18n";
import { BookOpen, Folder, MessageSquare, Plug, Trash2 } from "lucide-react";
import type { Connection, ExtensionKind, Model, Skill } from "./types";
import {
  groupName,
  extensionReadiness,
  extensionName,
  extensionDescription,
} from "./types";

export function ExtensionCards({
  items,
  kind,
  models,
  busy,
  onToggle,
  onDetails,
  onEdit,
  onDelete,
  onTry,
}: {
  items: (Skill | Connection)[];
  kind: ExtensionKind;
  models: Model[];
  busy: boolean;
  onToggle: (item: Skill | Connection) => void;
  onDetails: (item: Skill | Connection) => void;
  onEdit: (item: Skill | Connection) => void;
  onDelete: (item: Skill | Connection) => void;
  onTry?: (item: Skill) => void;
}) {
  const groups = new Map<string, (Skill | Connection)[]>();
  for (const item of items) {
    const name = groupName(item);
    groups.set(name, [...(groups.get(name) || []), item]);
  }
  return (
    <div className="extension-collections">
      {[...groups]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([name, list]) => (
          <section
            key={name}
            className="extension-collection"
            aria-label={t("{value0} collection", { value0: name })}
          >
            <div className="collection-heading-row">
              <h2 className="collection-heading">
                <Folder size={17} />
                {name}
                <span>{list.length}</span>
              </h2>
              {name === t("Getting started") && (
                <p>
                  {t(
                    "Start here, then adapt these instructions to your models.",
                  )}
                </p>
              )}
            </div>
            <div className="extension-grid">
              {list.map((item) => {
                const connection =
                  kind === "connections" ? (item as Connection) : null;
                const state = extensionReadiness(item, kind, models);
                return (
                  <article
                    className="extension-card"
                    key={item.id}
                    aria-label={extensionName(item)}
                  >
                    <div className="extension-card-top">
                      <div className="extension-card-identity">
                        {connection ? (
                          <Plug size={22} />
                        ) : (
                          <BookOpen size={22} />
                        )}
                        <div>
                          <h3>
                            <button
                              className="extension-title"
                              onClick={() => onDetails(item)}
                            >
                              {extensionName(item)}
                            </button>
                          </h3>
                          <p>
                            {extensionDescription(item) ||
                              (connection
                                ? t("External tools for your text models.")
                                : t("Instructions for your models."))}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={item.enabled}
                        aria-label={t("Enable {value0}", { value0: item.name })}
                        className={
                          "extension-switch " + (item.enabled ? "is-on" : "")
                        }
                        disabled={busy}
                        onClick={() => onToggle(item)}
                      >
                        <span className="switch-track">
                          <span />
                        </span>
                        {item.enabled ? t("Enabled") : t("Disabled")}
                      </button>
                    </div>
                    <div
                      className={`extension-readiness ${state.ready ? "is-ready" : ""}`}
                    >
                      <strong>{state.label}</strong>
                      <span>{state.detail}</span>
                    </div>
                    {connection && (
                      <p className="connection-summary">
                        {connection.transport === "http"
                          ? t("Connects to {value0}", {
                              value0: connection.url,
                            })
                          : t("Runs a local server")}
                        <span>
                          {connection.allowed_tools.length}
                          {t(" allowed tools")}
                        </span>
                      </p>
                    )}
                    {!!item.tags?.length && (
                      <div className="extension-tags">
                        {item.tags.map((tag) => (
                          <span key={tag}>#{tag}</span>
                        ))}
                      </div>
                    )}
                    <div className="model-bindings">
                      {item.model_ids.length ? (
                        item.model_ids.map((id) => (
                          <span key={id}>
                            {models.find((m) => m.id === id)?.name ||
                              t("Missing model")}
                          </span>
                        ))
                      ) : (
                        <span>{t("No models assigned")}</span>
                      )}
                    </div>
                    <div className="extension-card-actions">
                      {!connection && state.ready && onTry && (
                        <button
                          className="button primary"
                          disabled={busy}
                          onClick={() => onTry(item as Skill)}
                        >
                          <MessageSquare size={16} />
                          {t("Try in Chat")}
                        </button>
                      )}
                      <button
                        className="button secondary"
                        disabled={busy}
                        onClick={() => onEdit(item)}
                      >
                        {t("Read & configure")}
                      </button>
                      <button
                        className="text-button"
                        disabled={busy}
                        onClick={() => onDetails(item)}
                      >
                        {t("Details")}
                      </button>
                      <button
                        className="icon-button extension-delete"
                        aria-label={t("Delete {value0}", { value0: item.name })}
                        disabled={busy}
                        onClick={() => onDelete(item)}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ))}
    </div>
  );
}
