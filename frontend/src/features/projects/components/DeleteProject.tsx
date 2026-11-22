import { t } from "../../../shared/i18n";
import { AlertTriangle, LoaderCircle, ShieldCheck, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api, errorMessage } from "../../../shared/api/client";
import type { Project } from "../../../shared/api/types";
import { Modal } from "../../../shared/ui/Modal";

type Preview = {
  id: string;
  name: string;
  folder: string;
  preserved_models: string[];
  counts: Record<
    "output" | "dataset" | "training" | "automation_run" | "job",
    number
  >;
};

export function DeleteProject({
  project,
  onCancel,
  beforeDelete,
  onDeleted,
}: {
  project: Project;
  onCancel: () => void;
  beforeDelete: () => Promise<void>;
  onDeleted: (id: string) => void;
}) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void api<Preview>(
      `/projects/${project.id}/deletion`,
      undefined,
      undefined,
      controller.signal,
    )
      .then(setPreview)
      .catch((error) => {
        if (!controller.signal.aborted) setError(errorMessage(error));
      });
    return () => controller.abort();
  }, [project.id]);

  async function remove() {
    if (busy || !preview || confirmation !== preview.name) return;
    setBusy(true);
    setError("");
    try {
      await beforeDelete();
      await api(`/projects/${project.id}`, { confirmation }, "DELETE");
      onDeleted(project.id);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={t("Delete project permanently?")}
      onClose={busy ? () => {} : onCancel}
    >
      <form
        className="project-settings delete-project"
        onSubmit={(event) => {
          event.preventDefault();
          void remove();
        }}
      >
        <div className="delete-warning">
          <AlertTriangle size={22} />
          <div>
            <strong>{t("This cannot be undone.")}</strong>
            <p>
              {t(
                "All files in this project folder will be permanently deleted, including images, datasets, training and automation runs, and saved settings. This does not move them to the archive or Recycle Bin.",
              )}
            </p>
          </div>
        </div>
        <div className="project-location">
          <span>{t("FOLDER TO DELETE")}</span>
          <p>{preview?.folder || project.folder}</p>
        </div>
        {preview && (
          <p className="field-hint">
            {preview.counts.output}
            {t(" images · ")}
            {preview.counts.dataset}
            {t(" datasets ·")} {preview.counts.training}
            {t(" training runs ·")} {preview.counts.automation_run}
            {t(" automation runs")}
          </p>
        )}
        <div className="models-kept">
          <ShieldCheck size={19} />
          <div>
            <strong>{t("Your models stay.")}</strong>
            <p>
              {t(
                "Shared image and text models are kept. Registered models inside this project are copied to the shared library before deletion.",
              )}
            </p>
            {!!preview?.preserved_models.length && (
              <p>
                {t("Models to preserve: ")}
                {preview.preserved_models.join(", ")}.
              </p>
            )}
          </div>
        </div>
        {!preview && !error && (
          <p role="status">{t("Checking the project folder…")}</p>
        )}
        {error && (
          <p className="error-inline" role="alert">
            {error}
          </p>
        )}
        <label>
          {t("Type ")}
          <strong>{preview?.name || project.name}</strong>
          {t(" to confirm")}
          <input
            aria-label={t("Project name to confirm deletion")}
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            autoComplete="off"
            disabled={busy || !preview}
          />
        </label>
        <div className="delete-actions">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={onCancel}
          >
            {t("Keep project")}
          </button>
          <button
            type="submit"
            className="button danger"
            disabled={busy || !preview || confirmation !== preview.name}
          >
            {busy ? (
              <LoaderCircle size={16} className="spin" />
            ) : (
              <Trash2 size={16} />
            )}
            {busy ? t("Deleting…") : t("Delete permanently")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
