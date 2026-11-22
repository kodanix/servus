import { t } from "../../../shared/i18n";
import { projectsApi } from "../api";
import {
  Archive,
  ArchiveRestore,
  Check,
  LoaderCircle,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { errorMessage } from "../../../shared/api/client";
import type { Project } from "../../../shared/api/types";
import { Modal } from "../../../shared/ui/Modal";
import { DeleteProject } from "./DeleteProject";
import { ProjectDownloads } from "../../web/ProjectDownloads";

export function ProjectSettings({
  project,
  onClose,
  onSaved,
  beforeChange,
  onDeleted,
}: {
  project: Project;
  onClose: () => void;
  onSaved: (project: Project) => void;
  beforeChange: () => Promise<void>;
  onDeleted: (id: string) => void;
}) {
  const [name, setName] = useState(project.name);
  const [brief, setBrief] = useState(project.brief || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState(false);
  async function save(archived = !!project.archived) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await beforeChange();
      const updated = await projectsApi.update(project.id, {
        name: name.trim(),
        archived,
        brief: brief.trim(),
      });
      onSaved(updated);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  if (deleting)
    return (
      <DeleteProject
        project={project}
        onCancel={() => setDeleting(false)}
        beforeDelete={beforeChange}
        onDeleted={onDeleted}
      />
    );
  return (
    <Modal title={t("Project settings")} onClose={busy ? () => {} : onClose}>
      <form
        className="project-settings"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <label>
          {t("Project name")}
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={80}
            required
            autoFocus
          />
        </label>
        <p className="field-hint">
          {t(
            "Renaming updates the display name. Your folder stays in the same place.",
          )}
        </p>
        <div className="project-location">
          <span>{t("PROJECT FOLDER")}</span>
          <p>{project.folder}</p>
        </div>
        <label>
          {t("Project brief")}
          <textarea
            rows={4}
            maxLength={2000}
            value={brief}
            disabled={busy}
            onChange={(event) => setBrief(event.target.value)}
            placeholder={t("What do you want to make?")}
          />
        </label>
        {error && (
          <p className="error-inline" role="alert">
            {error}
          </p>
        )}
        <button
          className="button primary"
          disabled={busy || !name.trim()}
          type="submit"
        >
          {busy ? (
            <LoaderCircle size={16} className="spin" />
          ) : (
            <Check size={16} />
          )}
          {t("Save changes")}
        </button>
        <div className="archive-setting">
          <div>
            <strong>
              {project.archived
                ? t("Bring this project back")
                : t("Keep your workspace tidy")}
            </strong>
            <p className="field-hint">
              {project.archived
                ? t(
                    "Bring back every image, favorite, prompt, model choice and saved parameter, along with datasets and run history.",
                  )
                : t(
                    "Keep all files and saved settings. Restore the project from the Archived tab anytime.",
                  )}
            </p>
          </div>
          <button
            className="button secondary"
            type="button"
            disabled={busy || !name.trim()}
            onClick={() => void save(!project.archived)}
          >
            {project.archived ? (
              <ArchiveRestore size={16} />
            ) : (
              <Archive size={16} />
            )}
            {project.archived ? t("Restore project") : t("Archive project")}
          </button>
        </div>
        <ProjectDownloads projectId={project.id} />
        <div className="archive-setting delete-setting">
          <div>
            <strong>{t("Delete permanently")}</strong>
            <p className="field-hint">
              {t(
                "Remove the project folder and everything in it. Shared models are kept. Deleted projects cannot be restored.",
              )}
            </p>
          </div>
          <button
            type="button"
            className="button danger-outline"
            disabled={busy}
            onClick={() => setDeleting(true)}
          >
            <Trash2 size={16} />
            {t("Delete project")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
