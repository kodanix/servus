import { t } from "../../shared/i18n";
import { Copy, LoaderCircle, ShieldCheck, Trash2 } from "lucide-react";
import { useState } from "react";
import { api, errorMessage } from "../../shared/api/client";
import { Modal } from "../../shared/ui/Modal";
import type { Approval, AssistantStatus } from "./types";

export type WorkspaceTarget =
  | `project:${string}`
  | "files"
  | "tasks"
  | "projects"
  | "models"
  | "automation"
  | "train"
  | "insights"
  | "extensions";

export function ApprovalCard({
  approval,
  onChanged,
}: {
  approval: Approval;
  onChanged: () => Promise<void>;
}) {
  const [review, setReview] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function decide(accepted: boolean) {
    setBusy(true);
    setError("");
    try {
      await api(
        `/assistant/approvals/${approval.id}/${accepted ? "confirm" : "reject"}`,
        accepted ? { confirmation } : {},
      );
      await onChanged();
      setReview(false);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="assistant-approval">
      <Trash2 size={17} />
      <div>
        <strong>
          {t("Delete ")}
          {approval.preview.name}
        </strong>
        <p>
          {approval.status === "pending"
            ? t("Waiting for your confirmation. No files have been deleted.")
            : approval.status === "completed"
              ? t("Project deleted. Shared models were kept.")
              : t("Deletion declined.")}
        </p>
        {approval.status === "pending" && (
          <button className="button secondary" onClick={() => setReview(true)}>
            {t("Review deletion")}
          </button>
        )}
      </div>
      {review && (
        <Modal
          title={t("Confirm permanent deletion")}
          onClose={busy ? () => {} : () => setReview(false)}
        >
          <div className="project-settings">
            <p>
              {t(
                "This permanently deletes all files in this project, including images, datasets, runs and saved settings. It cannot be undone.",
              )}
            </p>
            <div className="project-location">
              <span>{t("Project folder")}</span>
              <p>{approval.preview.folder}</p>
            </div>
            <p className="field-hint">
              {t(
                "Shared models are kept. Registered models inside the project are copied to the shared library first.",
              )}
            </p>
            <label>
              {t("Type ")}
              {approval.preview.name}
              {t(" to confirm")}
              <input
                aria-label={t("Confirm project deletion")}
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
                disabled={busy}
                autoComplete="off"
              />
            </label>
            {error && (
              <p role="alert" className="error-inline">
                {error}
              </p>
            )}
            <div className="delete-actions">
              <button
                className="button secondary"
                disabled={busy}
                onClick={() => void decide(false)}
              >
                {t("Keep project")}
              </button>
              <button
                className="button danger"
                disabled={busy || confirmation !== approval.preview.name}
                onClick={() => void decide(true)}
              >
                {busy ? (
                  <LoaderCircle size={15} className="spin" />
                ) : (
                  <Trash2 size={15} />
                )}
                {t("Delete permanently")}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

export function ConnectionsDialog({
  status,
  approvals,
  onClose,
  onChanged,
}: {
  status: AssistantStatus | null;
  approvals: Approval[];
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [tools, setTools] = useState<{ name: string; description: string }[]>(
    [],
  );
  const endpoint = `${location.origin}/mcp/`;
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
      await onChanged();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={t("MCP & application tools")} onClose={onClose} wide>
      <div className="assistant-connections">
        <div className="models-kept">
          <ShieldCheck size={20} />
          <div>
            <strong>{t("One local tool layer. You stay in control.")}</strong>
            <p>
              {t(
                "The Chat assistant and external MCP clients share {count} application tools. Requested downloads and runs start automatically. Permanent deletion always requires your confirmation.",
                { count: status?.tool_count ?? 0 },
              )}
            </p>
          </div>
        </div>
        <div className="mcp-state">
          <div>
            <strong>{t("External MCP access")}</strong>
            <p className="field-hint">
              {t(
                "Off by default. Enable this only for clients you want to control Servus.",
              )}
            </p>
          </div>
          <button
            role="switch"
            aria-label={t("Enable MCP server")}
            aria-checked={!!status?.mcp_enabled}
            disabled={busy || !status?.has_token}
            className={`button ${status?.mcp_enabled ? "primary" : "secondary"}`}
            onClick={() =>
              void run(async () => {
                await api(
                  "/assistant/mcp",
                  { enabled: !status?.mcp_enabled },
                  "PUT",
                );
              })
            }
          >
            {status?.mcp_enabled ? t("Enabled") : t("Disabled")}
          </button>
        </div>
        <label>
          {t("Streamable HTTP endpoint")}
          <input aria-label={t("MCP endpoint")} readOnly value={endpoint} />
        </label>
        <div>
          <button
            className="button secondary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const result = await api<{ token: string }>(
                  "/assistant/mcp/token",
                  {},
                );
                setToken(result.token);
                setCopied(false);
              })
            }
          >
            {status?.has_token
              ? t("Replace access token")
              : t("Create access token")}
          </button>
          <p className="field-hint">
            {t(
              "Replacing the token revokes the previous one. Tokens are shown once and never sent to the chat model.",
            )}
          </p>
        </div>
        {token && (
          <div className="mcp-token">
            <label>
              {t("New access token")}
              <input
                aria-label={t("MCP access token")}
                readOnly
                type="password"
                value={token}
              />
            </label>
            <button
              className="button secondary"
              onClick={() =>
                void run(async () => {
                  await navigator.clipboard.writeText(token);
                  setCopied(true);
                })
              }
            >
              <Copy size={15} />
              {copied ? t("Copied") : t("Copy token")}
            </button>
          </div>
        )}
        <p className="field-hint">
          {t("Connect using an Authorization header: ")}
          <code>{t("Bearer YOUR_TOKEN")}</code>
          {t(
            ". Servus must be running. Browser-origin MCP requests are blocked; use a local MCP client.",
          )}
        </p>
        <details
          onToggle={(e) => {
            if (e.currentTarget.open && !tools.length)
              void run(async () => setTools(await api("/assistant/tools")));
          }}
        >
          <summary>{t("Available application tools")}</summary>
          <div className="mcp-tool-list">
            {tools.map((t) => (
              <div key={t.name}>
                <code>{t.name}</code>
                <p>{t.description}</p>
              </div>
            ))}
          </div>
        </details>
        {approvals
          .filter((a) => a.actor.source === "mcp")
          .map((a) => (
            <ApprovalCard key={a.id} approval={a} onChanged={onChanged} />
          ))}
        {error && (
          <p className="error-inline" role="alert">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
