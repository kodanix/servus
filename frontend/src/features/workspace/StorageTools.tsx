import { getLocale, t } from "../../shared/i18n";

import { Copy, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import "./operations.css";
import { api, errorMessage } from "../../shared/api/client";
import { formatBytes as size } from "../../shared/lib/format";
import { Modal } from "../../shared/ui/Modal";

type Move = {
  id: string;
  path: string;
  bytes: number;
  status: string;
  sources: string[];
};
type Backup = {
  id: string;
  path: string;
  size_bytes: number;
  created_at: string;
  include_models: boolean;
};
type State = {
  backups: Backup[];
  moves: Move[];
  image_root: string;
  text_root: string;
  maintenance: boolean;
};
type Preview = {
  destination: string;
  bytes: number;
  free_bytes: number;
  file_count: number;
  sources: string[];
  note: string;
};

/** Backups, and moving the models to another drive. */
export function StorageTools() {
  const [state, setState] = useState<State | null>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [backupDir, setBackupDir] = useState(""),
    [includeModels, setIncludeModels] = useState(false);
  const [restoreSource, setRestoreSource] = useState(""),
    [restoreDir, setRestoreDir] = useState(""),
    [moveDir, setMoveDir] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null),
    [cleanup, setCleanup] = useState<Move | null>(null),
    [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    const refresh = () =>
      api<State>("/backups")
        .then((s) => {
          if (alive) setState(s);
        })
        .catch((e) => {
          if (alive) setError(errorMessage(e));
        });
    void refresh();
    const timer = setInterval(() => void refresh(), 2000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);
  async function run(path: string, body: object) {
    setError("");
    setNotice("");
    setBusy(true);
    try {
      await api(path, body);
      setNotice(t("Started. It appears below when it is done."));
      setPreview(null);
      setCleanup(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function pick(set: (value: string) => void) {
    try {
      const r = await api<{ path: string | null }>("/system/pick-path", {
        mode: "folder",
      });
      if (r.path) set(r.path);
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  const locked = busy || state?.maintenance;
  return (
    <div className="storage-tools">
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="ops-notice" role="status">
          {notice}
        </p>
      )}
      {state?.maintenance && (
        <p className="ops-notice">
          {t(
            "Servus is copying files. You can change things again when it is done.",
          )}
        </p>
      )}
      <section className="ops-card">
        <h4>{t("Make a backup")}</h4>
        <p>
          {t(
            "Saves your chats, projects, pictures and settings in one ZIP file.",
          )}
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run("/backups", {
              destination: backupDir,
              include_models: includeModels,
            });
          }}
        >
          <label>
            {t("Backup folder")}
            <div className="ops-path">
              <input
                aria-label={t("Backup folder")}
                required
                value={backupDir}
                onChange={(e) => setBackupDir(e.target.value)}
                placeholder={t("D:\\Backups")}
              />
              <button
                type="button"
                className="button secondary"
                disabled={locked}
                onClick={() => void pick(setBackupDir)}
              >
                {t("Browse")}
              </button>
            </div>
          </label>
          <label className="ops-check">
            <input
              type="checkbox"
              checked={includeModels}
              onChange={(e) => setIncludeModels(e.target.checked)}
            />
            {t("Also save the models (very large)")}
          </label>
          <button className="button primary" disabled={locked}>
            {t("Create backup")}
          </button>
        </form>
      </section>
      <section className="ops-card">
        <h4>{t("Restore a backup")}</h4>
        <p>
          {t(
            "Opens a backup in a new folder. What you have now stays untouched.",
          )}
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run("/backups/restore", {
              source: restoreSource,
              destination: restoreDir,
            });
          }}
        >
          <label>
            {t("Backup file")}
            <input
              aria-label={t("Backup file")}
              required
              value={restoreSource}
              onChange={(e) => setRestoreSource(e.target.value)}
            />
          </label>
          <label>
            {t("New folder")}
            <input
              aria-label={t("Restore folder")}
              required
              value={restoreDir}
              onChange={(e) => setRestoreDir(e.target.value)}
              placeholder={t("D:\\Servus-Restored")}
            />
          </label>
          <p className="field-hint">
            {t(
              "When it is done, open “Start-Restored-Servus” in the new folder.",
            )}
          </p>
          <button className="button secondary" disabled={locked}>
            {t("Restore")}
          </button>
        </form>
      </section>
      <section className="ops-card">
        <h4>{t("Move your models to another drive")}</h4>
        <p>
          {t(
            "Useful when this drive is getting full. Servus copies and checks everything before it switches.",
          )}
        </p>
        <dl className="ops-paths">
          <dt>{t("Picture models")}</dt>
          <dd>{state?.image_root}</dd>
          <dt>{t("Chat models")}</dt>
          <dd>{state?.text_root}</dd>
        </dl>
        <form
          className="ops-form"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError("");
            try {
              setPreview(
                await api<Preview>("/storage/move/preview", {
                  destination: moveDir,
                }),
              );
            } catch (err) {
              setError(errorMessage(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            {t("New folder for models")}
            <input
              required
              aria-label={t("New folder for models")}
              value={moveDir}
              onChange={(e) => setMoveDir(e.target.value)}
              placeholder={t("D:\\Servus-Models")}
            />
          </label>
          <button className="button secondary" disabled={locked}>
            {t("Review move")}
          </button>
        </form>
        {state?.moves
          .filter((m) => m.status === "copied")
          .map((m) => (
            <div className="ops-history" key={m.id}>
              <div>
                <strong>
                  {t("Verified copy: ")}
                  {size(m.bytes)}
                </strong>
                <small>{m.path}</small>
                <p>{t("Original copies are still on disk.")}</p>
              </div>
              <button
                className="button secondary danger"
                disabled={locked}
                onClick={() => {
                  setCleanup(m);
                  setConfirmation("");
                }}
              >
                <Trash2 size={14} />
                {t("Delete old copies")}
              </button>
            </div>
          ))}
      </section>
      <section className="ops-card">
        <h4>{t("Your backups")}</h4>
        {!state?.backups.length && <p>{t("No backups yet.")}</p>}
        {state?.backups.map((b) => (
          <div className="ops-history" key={b.id}>
            <div>
              <strong>
                {new Date(b.created_at).toLocaleString(getLocale())}
              </strong>
              <small>{b.path}</small>
              <small>
                {size(b.size_bytes)}
                {b.include_models && `, ${t("with models")}`}
              </small>
            </div>
            <div className="ops-actions">
              <button
                className="button secondary"
                onClick={() => setRestoreSource(b.path)}
              >
                {t("Restore this")}
              </button>
              <button
                className="icon-button"
                aria-label={t("Copy backup path")}
                onClick={() =>
                  void navigator.clipboard
                    .writeText(b.path)
                    .catch(() =>
                      setError(
                        t("Could not copy. Select the path to copy it."),
                      ),
                    )
                }
              >
                <Copy size={15} />
              </button>
            </div>
          </div>
        ))}
      </section>
      {preview && (
        <Modal
          title={t("Review model library move")}
          onClose={() => setPreview(null)}
        >
          <p>{preview.note}</p>
          <dl className="ops-paths">
            <dt>{t("Destination")}</dt>
            <dd>{preview.destination}</dd>
            <dt>{t("Files")}</dt>
            <dd>{preview.file_count}</dd>
            <dt>{t("Space required")}</dt>
            <dd>{size(preview.bytes)}</dd>
            <dt>{t("Available")}</dt>
            <dd>{size(preview.free_bytes)}</dd>
          </dl>
          <button
            className="button primary"
            disabled={
              locked || preview.free_bytes < preview.bytes + 64 * 1024 ** 2
            }
            onClick={() =>
              void run("/storage/move", { destination: preview.destination })
            }
          >
            {t("Copy, verify and switch")}
          </button>
        </Modal>
      )}
      {cleanup && (
        <Modal
          title={t("Delete old model copies")}
          onClose={() => setCleanup(null)}
        >
          <p>
            {t(
              "This permanently deletes the verified original files below. Servus checks the replacements again first.",
            )}
          </p>
          <ul>
            {cleanup.sources.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
          <label>
            {t("Type DELETE OLD COPIES")}
            <input
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
            />
          </label>
          <button
            className="button primary danger"
            disabled={locked || confirmation !== "DELETE OLD COPIES"}
            onClick={() =>
              void run(`/storage/moves/${cleanup.id}/cleanup`, { confirmation })
            }
          >
            {t("Permanently delete old copies")}
          </button>
        </Modal>
      )}
    </div>
  );
}
