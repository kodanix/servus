import { getLocale, t } from "../../shared/i18n";

import { Copy, Download, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Modal } from "../../shared/ui/Modal";
import { SuggestionInput } from "../../shared/ui/SuggestionInput";
import type {
  Connection,
  DeletionPreview,
  Model,
  SelectedExtension,
  Skill,
} from "./types";
import {
  confirmationRequired,
  groupName,
  extensionName,
  extensionDescription,
} from "./types";

export function OrganizationFields({
  item,
  groups,
  onChange,
}: {
  item: Skill | Connection;
  groups: string[];
  onChange: (value: { group?: string; tags?: string[] }) => void;
}) {
  // Preserve commas/spaces while editing; normalization is performed when saved.
  const [tags, setTags] = useState((item.tags || []).join(", "));
  return (
    <div className="extension-fields">
      <label>
        {t("Collection")}
        <SuggestionInput
          aria-label={t("Extension collection")}
          suggestions={groups}
          maxLength={60}
          placeholder={t("e.g. Writing, Research, Local tools")}
          value={item.group || ""}
          onValueChange={(group) => onChange({ group })}
        />
      </label>
      <label>
        {t("Tags")}
        <input
          aria-label={t("Extension tags")}
          value={tags}
          maxLength={500}
          placeholder={t("e.g. coding, notes")}
          onChange={(e) => {
            setTags(e.target.value);
            onChange({
              tags: e.target.value
                .split(",")
                .map((t) => t.trim())
                .filter(Boolean),
            });
          }}
        />
        <small className="field-hint">
          {t("Up to 12 tags, separated by commas.")}
        </small>
      </label>
    </div>
  );
}

export function ExtensionDetails({
  selected,
  models,
  busy,
  error,
  onClose,
  onEdit,
  onDelete,
  onToggle,
  onExport,
}: {
  selected: SelectedExtension;
  models: Model[];
  busy: boolean;
  error: string;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onToggle: () => void;
  onExport: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const { item, kind } = selected;
  const connection = kind === "connections" ? (item as Connection) : null;
  return (
    <Modal title={extensionName(item)} onClose={onClose} wide>
      <div className="extension-details">
        <div className="extension-detail-status">
          <span className="category-chip">
            {connection ? t("MCP connection") : t("Model skill")} ·{" "}
            {groupName(item)}
          </span>
          <button
            role="switch"
            aria-label={t("Enable {value0}", { value0: item.name })}
            aria-checked={item.enabled}
            className={"extension-switch " + (item.enabled ? "is-on" : "")}
            disabled={busy}
            onClick={onToggle}
          >
            <span className="switch-track">
              <span />
            </span>
            {item.enabled ? t("Enabled") : t("Disabled")}
          </button>
        </div>
        <p>
          {extensionDescription(item) ||
            (connection
              ? t("Connect your models to external tools.")
              : t("Instructions applied to assigned models."))}
        </p>
        <dl className="extension-facts">
          <dt>{t("Applies to")}</dt>
          <dd>
            {item.model_ids
              .map(
                (id) =>
                  models.find((m) => m.id === id)?.name || t("Missing model"),
              )
              .join(", ") || t("No models assigned")}
          </dd>
          <dt>{t("When it runs")}</dt>
          <dd>
            {!item.enabled
              ? t("Switched off. It will not be used for new requests.")
              : connection
                ? t(
                    "Only in Assistant mode, for assigned models and allowed tools.",
                  )
                : t(
                    "On new replies with an assigned text model; image assignments guide assistant planning.",
                  )}
          </dd>
          {!!item.tags?.length && (
            <>
              <dt>{t("Tags")}</dt>
              <dd>{item.tags.join(", ")}</dd>
            </>
          )}
          {connection && (
            <>
              <dt>
                {connection.transport === "http"
                  ? t("Connects to")
                  : t("Starts")}
              </dt>
              <dd>
                <code>
                  {connection.transport === "http"
                    ? connection.url
                    : connection.command}
                </code>
                {connection.transport === "stdio" &&
                  !!connection.args.length && (
                    <ul>
                      {connection.args.map((arg, i) => (
                        <li key={i}>
                          <code>{arg}</code>
                        </li>
                      ))}
                    </ul>
                  )}
              </dd>
              {connection.cwd && (
                <>
                  <dt>{t("Working folder")}</dt>
                  <dd>{connection.cwd}</dd>
                </>
              )}
              <dt>{t("Authentication")}</dt>
              <dd>
                {connection.token_env
                  ? t("Token from environment variable {value0}", {
                      value0: connection.token_env,
                    })
                  : t("No HTTP token configured")}
              </dd>
            </>
          )}
          {item.source && (
            <>
              <dt>{t("Imported from")}</dt>
              <dd>{item.source}</dd>
            </>
          )}
          {item.revision && (
            <>
              <dt>{t("Pinned revision")}</dt>
              <dd>
                <code>{item.revision}</code>
              </dd>
            </>
          )}
          {!connection && (
            <>
              <dt>{t("License")}</dt>
              <dd>{(item as Skill).license || t("User supplied")}</dd>
            </>
          )}
          {item.updated_at && (
            <>
              <dt>{t("Updated")}</dt>
              <dd>{new Date(item.updated_at).toLocaleString(getLocale())}</dd>
            </>
          )}
        </dl>
        {connection ? (
          <section>
            <h3>{t("What this server can do")}</h3>
            {connection.tools?.length ? (
              <div className="readable-tools">
                {connection.tools.map((tool) => (
                  <article key={tool.name}>
                    <strong>{tool.name}</strong>
                    <span className="category-chip">
                      {connection.allowed_tools.includes(tool.name)
                        ? t("Allowed")
                        : t("Not allowed")}
                    </span>
                    <p>
                      {tool.description ||
                        t("This server did not provide a description.")}
                    </p>
                    <small>
                      {confirmationRequired(tool, connection)
                        ? t("Requires your confirmation.")
                        : t("Allowed requests can run automatically.")}
                    </small>
                  </article>
                ))}
              </div>
            ) : (
              <p className="muted">
                {t(
                  "No tools discovered yet. Use Configure → Discover tools to read this server's capabilities.",
                )}
              </p>
            )}
          </section>
        ) : (
          <section>
            <h3>{t("Instructions")}</h3>
            <div className="skill-reading">
              <Markdown
                remarkPlugins={[remarkGfm]}
                skipHtml
                components={{
                  img: ({ alt }) => (
                    <span>
                      {t("[Image: ")}
                      {alt || t("external image")}]
                    </span>
                  ),
                  a: ({ href, children }) => (
                    <a href={href} target="_blank" rel="noreferrer">
                      {children}
                    </a>
                  ),
                }}
              >
                {(item as Skill).content}
              </Markdown>
            </div>
            <details className="readable-config">
              <summary>{t("Markdown source")}</summary>
              <pre>{(item as Skill).content}</pre>
            </details>
          </section>
        )}
        <div className="extension-file">
          <strong>{t("Local file")}</strong>
          <code>{item.path}</code>
          <button
            className="button secondary"
            onClick={() =>
              void navigator.clipboard
                .writeText(item.path || "")
                .then(() => setCopied(true))
                .catch(() => setCopied(false))
            }
          >
            <Copy size={14} />
            {copied ? t("Copied") : t("Copy path")}
          </button>
        </div>
        <p className="field-hint">
          {t(
            "Turning this off preserves its settings. Changes apply to future requests; an already running reply or external operation may finish.",
          )}
        </p>
        {error && (
          <p className="error-inline" role="alert">
            {error}
          </p>
        )}
        <div className="extension-detail-actions">
          <button className="button danger" onClick={onDelete} disabled={busy}>
            <Trash2 size={15} />
            {t("Delete")}
          </button>
          <button
            className="button secondary"
            onClick={onExport}
            disabled={busy}
          >
            <Download size={15} />
            {t("Export ")}
            {connection ? t("mcp.json") : t("SKILL.md")}
          </button>
          <button className="button primary" onClick={onEdit} disabled={busy}>
            <Pencil size={15} />
            {t("Configure")}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function DeleteExtension({
  preview,
  busy,
  error,
  onClose,
  onDelete,
}: {
  preview: DeletionPreview;
  busy: boolean;
  error: string;
  onClose: () => void;
  onDelete: (name: string) => void;
}) {
  const [name, setName] = useState("");
  return (
    <Modal
      title={t("Delete {value0}", {
        value0: preview.kind === "skills" ? "skill" : "MCP connection",
      })}
      onClose={onClose}
    >
      <form
        className="extension-form"
        onSubmit={(e) => {
          e.preventDefault();
          onDelete(name);
        }}
      >
        <p>
          <strong>{preview.name}</strong>
        </p>
        <p>{preview.description}</p>
        <div className="deletion-paths">
          {preview.paths.map((path) => (
            <code key={path}>{path}</code>
          ))}
        </div>
        <p className="field-hint">
          {preview.preserved}
          {t(" Other files in the skill folder are also preserved.")}
        </p>
        <p className="field-hint">
          {t("This removes assignments to ")}
          {preview.model_count}{" "}
          {preview.model_count === 1 ? t("model") : t("models")}
          {t(". This cannot be undone.")}
        </p>
        <label>
          {t("Type the exact extension name")}
          <input
            aria-label={t("Confirm extension name")}
            autoComplete="off"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {error && (
          <p role="alert" className="error-inline">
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
            {t("Keep extension")}
          </button>
          <button
            className="button danger"
            disabled={busy || name !== preview.name}
          >
            {t("Delete permanently")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
