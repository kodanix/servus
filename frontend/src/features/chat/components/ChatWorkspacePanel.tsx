import { t } from "../../../shared/i18n";
import { useEffect, useState } from "react";
import { FolderCode } from "lucide-react";
import { api, errorMessage } from "../../../shared/api/client";
import { Select } from "../../../shared/ui/Select";
import type { Chat } from "../types";

type Workspace = {
  id: string;
  project_id: string;
  name: string;
  assistant_enabled: boolean;
};
type Project = { id: string; name: string; archived: boolean };

export function ChatWorkspacePanel({
  chat,
  disabled,
  onChange,
  onSetup,
}: {
  chat: Chat;
  disabled: boolean;
  onChange: (workspaceId: string | null) => Promise<void>;
  onSetup: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [choices, setChoices] = useState<
    (Workspace & { project_name: string })[]
  >([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void Promise.all([
      api<Workspace[]>("/sandboxes", undefined, undefined, controller.signal),
      api<Project[]>("/projects", undefined, undefined, controller.signal),
    ])
      .then(([workspaces, projects]) => {
        if (controller.signal.aborted) return;
        setChoices(
          workspaces.flatMap((workspace) => {
            const project = projects.find(
              (p) => p.id === workspace.project_id && !p.archived,
            );
            return project
              ? [{ ...workspace, project_name: project.name }]
              : [];
          }),
        );
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(errorMessage(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [open, chat.id]);
  return (
    <details
      className="chat-workspace-panel"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        <FolderCode size={15} />
        {t(" Container workspace")}{" "}
        <span>
          {chat.workspace_id
            ? chat.assistant_enabled
              ? t("Connected")
              : t("Paused")
            : t("Off")}
        </span>
      </summary>
      <div className="chat-workspace-body">
        <p>
          {t(
            "Let this assistant edit and run code in one project workspace. Workspace access and Assistant mode must both be enabled. Only workspace files are shared with the container.",
          )}
        </p>
        <div className="chat-workspace-controls">
          <label>
            {t("Workspace")}
            <Select
              aria-label={t("Chat workspace")}
              value={chat.workspace_id || ""}
              disabled={disabled || loading || !chat.assistant_enabled}
              onValueChange={(value) => void onChange(value || null)}
            >
              <option value="">{t("Off — no workspace access")}</option>
              {chat.workspace_id &&
                !choices.some((w) => w.id === chat.workspace_id) && (
                  <option value={chat.workspace_id} disabled>
                    {t("Saved workspace unavailable")}
                  </option>
                )}
              {choices.map((workspace) => (
                <option
                  key={workspace.id}
                  value={workspace.id}
                  disabled={!workspace.assistant_enabled}
                >
                  {workspace.project_name} / {workspace.name}
                  {!workspace.assistant_enabled ? t(" · access off") : ""}
                </option>
              ))}
            </Select>
          </label>
          <button type="button" className="text-button" onClick={onSetup}>
            {t("Set up in a project")}
          </button>
        </div>
        {!chat.assistant_enabled && (
          <p className="field-hint">
            {t("Turn on Assistant mode to connect a workspace.")}
          </p>
        )}
        {error && (
          <p role="alert" className="error-inline">
            {error}
          </p>
        )}
      </div>
    </details>
  );
}
