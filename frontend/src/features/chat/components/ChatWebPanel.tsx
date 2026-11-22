import { t } from "../../../shared/i18n";
import { useEffect, useState } from "react";
import { Globe } from "lucide-react";
import { api, errorMessage } from "../../../shared/api/client";
import { useAsyncAction } from "../../../shared/hooks/useAsyncAction";
import { Select } from "../../../shared/ui/Select";
import { ProjectDownloads } from "../../web/ProjectDownloads";
import type { Chat } from "../types";

type Status = {
  browser: { open: boolean; snapshot: { url: string; title: string } | null };
};
export function ChatWebPanel({
  chat,
  disabled,
  onProject,
}: {
  chat: Chat;
  disabled: boolean;
  onProject: (id: string | null) => Promise<void>;
}) {
  const [projects, setProjects] = useState<
    { id: string; name: string; archived: boolean }[]
  >([]);
  const [status, setStatus] = useState<Status | null>(null);
  const { busy, error, setError, perform } = useAsyncAction({});
  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      try {
        const [nextProjects, nextStatus] = await Promise.all([
          api<typeof projects>("/projects"),
          api<Status>(`/web/chats/${chat.id}`),
        ]);
        if (alive) {
          setProjects(nextProjects);
          setStatus(nextStatus);
        }
      } catch (e) {
        if (alive) setError(errorMessage(e));
      }
    };
    void refresh();
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 4000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [chat.id]);
  return (
    <div className="chat-web-panel">
      <h3>
        <Globe size={17} />
        {t("Web, files & screenshots")}
      </h3>
      <p className="field-hint">
        {chat.assistant_enabled
          ? t("Ready to search the web, read pages and use a private browser.")
          : t(
              "Turn on Assistant to search the web, download files and browse websites.",
            )}{" "}
        {t(
          "Attach or paste screenshots in the message box to read their text locally.",
        )}
      </p>
      <label>
        {t("Save downloads to")}
        <Select
          aria-label={t("Download project")}
          value={chat.web_project_id || ""}
          disabled={disabled || busy}
          onValueChange={(id) => void perform(() => onProject(id || null))}
        >
          <option value="">{t("Ask each time")}</option>
          {projects
            .filter((p) => !p.archived)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </Select>
      </label>
      <p className="field-hint">
        {t(
          "Files stay in the project. They are not opened or executed automatically.",
        )}
      </p>
      <div className="web-browser-status">
        <span>
          {status?.browser.open
            ? t("Browser open · {value0}", {
                value0: status.browser.snapshot?.title || "New page",
              })
            : t("Private browser · closed")}
        </span>
        {status?.browser.open && (
          <button
            className="button secondary"
            disabled={busy}
            onClick={() =>
              void perform(async () => {
                await api(`/web/chats/${chat.id}/close`, {});
                setStatus({ browser: { open: false, snapshot: null } });
              })
            }
          >
            {t("Close browser")}
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="error-inline">
          {error}
        </p>
      )}
      {chat.web_project_id && (
        <ProjectDownloads projectId={chat.web_project_id} />
      )}
    </div>
  );
}
