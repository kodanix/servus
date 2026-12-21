import { t } from "../../shared/i18n";
import { FolderOpen, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "../../shared/api/client";
import "./folders.css";

type SharedFolder = {
  id: string;
  name: string;
  path: string;
  available: boolean;
};
type FolderRequest = { id: string; path: string; reason: string };

/** The question a person answers when the assistant asks to use a folder. */
export function FolderRequests({
  chatId,
  disabled,
  onAllowed,
}: {
  chatId: string;
  disabled?: boolean;
  /** Repeats the request that needed the folder, so the person does not have to ask twice. */
  onAllowed?: (request: string) => void;
}) {
  const [requests, setRequests] = useState<FolderRequest[]>([]);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setRequests(
        await api<FolderRequest[]>(
          `/folders/requests?chat_id=${encodeURIComponent(chatId)}`,
        ),
      );
    } catch {
      // The next check tries again; a missed check must not interrupt the chat.
    }
  }, [chatId]);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 3000);
    return () => window.clearInterval(timer);
  }, [load]);
  async function answer(request: FolderRequest, allow: boolean) {
    setError("");
    try {
      await api(`/folders/requests/${request.id}`, { allow });
      await load();
      if (allow && request.reason) onAllowed?.(request.reason);
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  if (!requests.length) return null;
  return (
    <div
      className="folder-requests"
      role="group"
      aria-label={t("Folder permission")}
    >
      {requests.map((request) => (
        <div key={request.id} className="folder-request" role="alert">
          <FolderOpen size={18} />
          <div>
            <strong>{t("Let the assistant use this folder?")}</strong>
            <code>{request.path}</code>
            <p>
              {t("Needed for your request: {value0}", {
                value0: request.reason,
              })}
            </p>
            <p className="field-hint">
              {t(
                "If you allow it, the assistant can look at, read, copy, move and zip files in this folder. It cannot delete or overwrite anything, and cannot reach other folders.",
              )}
            </p>
            <div className="folder-request-actions">
              <button
                className="button primary"
                disabled={disabled}
                onClick={() => void answer(request, true)}
              >
                {t("Allow and continue")}
              </button>
              <button
                className="button secondary"
                disabled={disabled}
                onClick={() => void answer(request, false)}
              >
                {t("Don't allow")}
              </button>
            </div>
          </div>
        </div>
      ))}
      {error && (
        <p className="error-inline" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** The folders a person has shared with the assistant, with a way to add and remove them. */
export function SharedFolderList({ disabled }: { disabled?: boolean }) {
  const [folders, setFolders] = useState<SharedFolder[]>([]);
  const [path, setPath] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setFolders(await api<SharedFolder[]>("/folders"));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);
  useEffect(() => void load(), [load]);
  async function run(action: () => Promise<unknown>) {
    setError("");
    try {
      await action();
      await load();
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  const share = (value: string) =>
    run(async () => {
      await api("/folders", { path: value });
      setPath("");
    });
  const choose = window.servusDesktop?.chooseFolder;
  return (
    <section
      className="shared-folders"
      aria-label={t("Folders on this computer")}
    >
      <h3>{t("Folders on this computer")}</h3>
      <p className="field-hint">
        {t(
          "With Assistant mode on, the assistant can look at, read, copy, move and zip files in the folders you share here. It cannot delete or overwrite anything, and cannot reach any other folder.",
        )}
      </p>
      {folders.length > 0 && (
        <ul>
          {folders.map((folder) => (
            <li key={folder.id}>
              <FolderOpen size={15} />
              <span>
                <strong>{folder.name}</strong>
                <code>{folder.path}</code>
                {!folder.available && <em>{t("Not available right now")}</em>}
              </span>
              <button
                className="icon-button"
                disabled={disabled}
                aria-label={t("Stop sharing {value0}", { value0: folder.name })}
                title={t("Stop sharing")}
                onClick={() =>
                  void run(() =>
                    api(`/folders/${folder.id}`, undefined, "DELETE"),
                  )
                }
              >
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {choose ? (
        <button
          className="button secondary"
          disabled={disabled}
          onClick={() =>
            void run(async () => {
              const value = await choose();
              if (value) await api("/folders", { path: value });
            })
          }
        >
          <FolderOpen size={15} />
          {t("Share a folder…")}
        </button>
      ) : (
        <form
          className="shared-folder-form"
          onSubmit={(event) => {
            event.preventDefault();
            void share(path);
          }}
        >
          <label>
            {t("Full path of the folder")}
            <input
              value={path}
              placeholder="C:\\Users\\You\\Documents\\Work"
              onChange={(event) => setPath(event.target.value)}
            />
          </label>
          <button
            className="button secondary"
            disabled={disabled || !path.trim()}
          >
            {t("Share folder")}
          </button>
        </form>
      )}
      {error && (
        <p className="error-inline" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
