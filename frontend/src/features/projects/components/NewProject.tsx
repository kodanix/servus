import { t } from "../../../shared/i18n";
import { projectsApi } from "../api";
import { ArrowRight, FolderOpen, LoaderCircle } from "lucide-react";
import type { FormEvent } from "react";
import { useState } from "react";
import { api, errorMessage } from "../../../shared/api/client";
import type { Project } from "../../../shared/api/types";
import type { ProjectTemplateResponse } from "../../../shared/api/generated";
import { Modal } from "../../../shared/ui/Modal";
import { useProjectTemplates } from "../hooks/useProjectTemplates";
import { ProjectTemplatePicker } from "./ProjectTemplatePicker";
import "../templates.css";

export function NewProject({
  defaultFolder,
  onClose,
  onCreated,
}: {
  defaultFolder: string;
  onClose: () => void;
  onCreated: (project: Project) => void;
}) {
  const [name, setName] = useState("");
  const [folder, setFolder] = useState(defaultFolder);
  const [templateId, setTemplateId] =
    useState<ProjectTemplateResponse["id"]>("text-to-image");
  const [brief, setBrief] = useState("");
  const templates = useProjectTemplates();
  const selected = templates.data.find((item) => item.id === templateId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !selected || !name.trim()) return;
    setBusy(true);
    setError("");
    try {
      onCreated(
        await projectsApi.create({
          name: name.trim(),
          parent_folder: folder || null,
          template_id: templateId,
          brief: brief.trim(),
        }),
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  async function browse() {
    try {
      const result = await api<{ path: string | null }>("/system/pick-path", {
        mode: "folder",
      });
      if (result.path) setFolder(result.path);
    } catch (err) {
      setError(errorMessage(err));
    }
  }
  return (
    <Modal title={t("New project")} onClose={busy ? () => {} : onClose}>
      <p className="muted modal-intro">
        {t("Start with a template. Add other tools as your project grows.")}
      </p>
      <form onSubmit={submit} className="form-stack new-project-form">
        {templates.error ? (
          <div className="template-load-error">
            <p role="alert" className="error-inline">
              {t("Templates could not be loaded. ")}
              {templates.error}
            </p>
            <button
              type="button"
              className="button secondary"
              onClick={templates.retry}
            >
              {t("Try again")}
            </button>
          </div>
        ) : !templates.data.length ? (
          <span role="status" aria-label={t("Loading project templates")}>
            <LoaderCircle className="spin" size={18} />
          </span>
        ) : (
          <ProjectTemplatePicker
            templates={templates.data}
            value={templateId}
            onChange={setTemplateId}
            disabled={busy}
          />
        )}
        {selected?.setup_required && (
          <p className="project-template-note" role="note">
            {t(selected.setup_note)}
          </p>
        )}
        <label>
          {t("Project name")}
          <input
            required
            disabled={busy}
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("Give your idea a name")}
          />
        </label>
        <details className="project-create-options">
          <summary>{t("More options")}</summary>
          <div className="form-stack">
            <label>
              {t("Project brief (optional)")}
              <textarea
                rows={3}
                maxLength={2000}
                disabled={busy}
                value={brief}
                onChange={(event) => setBrief(event.target.value)}
                placeholder={t("What do you want to make?")}
              />
            </label>
            <label>
              {t("Save projects in")}
              <div className="input-action">
                <input
                  value={folder}
                  disabled={busy}
                  onChange={(e) => setFolder(e.target.value)}
                  placeholder={t("Folder path")}
                />
                <button
                  type="button"
                  className="icon-button"
                  onClick={browse}
                  disabled={busy}
                  aria-label={t("Choose project folder")}
                >
                  <FolderOpen size={18} />
                </button>
              </div>
            </label>
            <p className="field-hint">
              {t("A new folder will be created here for this project.")}
            </p>
          </div>
        </details>
        {error && (
          <p role="alert" className="error-inline">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button
            type="button"
            className="button secondary"
            onClick={onClose}
            disabled={busy}
          >
            {t("Cancel")}
          </button>
          <button
            className="button primary"
            disabled={busy || !name.trim() || !selected}
          >
            {busy ? (
              <LoaderCircle className="spin" size={17} />
            ) : (
              <ArrowRight size={17} />
            )}
            {t("Create project")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
