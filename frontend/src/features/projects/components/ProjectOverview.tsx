import { t } from "../../../shared/i18n";
import {
  Check,
  Copy,
  FolderOpen,
  Image,
  LoaderCircle,
  Workflow,
  Wrench,
} from "lucide-react";
import { useState } from "react";
import type { Project } from "../../../shared/api/types";
import { errorMessage } from "../../../shared/api/client";
import { PageHeader } from "../../../shared/ui/PageHeader";
import { ProjectDownloads } from "../../web/ProjectDownloads";
import { useProjectTemplates } from "../hooks/useProjectTemplates";

export function ProjectOverview({
  project,
  onImages,
  onWorkspace,
  onModels,
  onAutomation,
}: {
  project: Project;
  onImages: () => void;
  onWorkspace: () => void;
  onModels: (task: string) => void;
  onAutomation: () => void;
}) {
  const templates = useProjectTemplates();
  const template = templates.data.find(
    (item) => item.id === (project.template_id || "text-to-image"),
  );
  const [copied, setCopied] = useState("");
  const [error, setError] = useState("");
  async function copyPath(path: string) {
    try {
      await navigator.clipboard.writeText(path);
      setCopied(path);
      setError("");
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }
  return (
    <main
      className="page project-overview"
      data-template={project.template_id || "text-to-image"}
    >
      <PageHeader
        title={template?.title || t("Project")}
        description={
          project.brief ||
          template?.description ||
          t("Your files, tools and project settings.")
        }
      />
      {templates.error && (
        <div className="template-load-error">
          <p className="error-inline" role="alert">
            {t("Project setup could not be loaded. ")}
            {templates.error}
          </p>
          <button className="button secondary" onClick={templates.retry}>
            {t("Try again")}
          </button>
        </div>
      )}
      {!template && !templates.error && (
        <span role="status" aria-label={t("Loading project setup")}>
          <LoaderCircle className="spin" size={20} />
        </span>
      )}
      {template && (
        <div className="project-overview-grid">
          <section
            className="project-overview-panel project-get-started"
            aria-labelledby="project-start-heading"
          >
            <div className="project-panel-heading">
              <h2 id="project-start-heading">
                {template.setup_required
                  ? t("Audio setup required")
                  : t("Make this project yours")}
              </h2>
              {template.setup_required && (
                <span className="project-setup-badge">
                  {t("Folder template")}
                </span>
              )}
            </div>
            <p className="muted">{t(template.setup_note)}</p>
            <ol className="project-next-steps">
              {template.steps.map((step) => (
                <li key={step}>{t(step)}</li>
              ))}
            </ol>
            <div className="project-tool-actions">
              {template.id === "text-to-image" ? (
                <button className="button primary" onClick={onImages}>
                  <Image size={17} />
                  {t("Open image studio")}
                </button>
              ) : (
                <button className="button primary" onClick={onWorkspace}>
                  <Wrench size={17} />
                  {t("Set up workspace")}
                </button>
              )}
              {template.model_task && (
                <button
                  className="button secondary"
                  onClick={() => onModels(template.model_task!)}
                >
                  {t("Explore models")}
                </button>
              )}
              <button className="button secondary" onClick={onAutomation}>
                <Workflow size={17} />
                {t("Automations")}
              </button>
            </div>
            {template.setup_required && (
              <p className="field-hint">
                {t(
                  "The model database is for discovery. Importing a model does not add an audio runner. Container tools need Docker or Podman and manual configuration.",
                )}
              </p>
            )}
          </section>
          <section
            className="project-overview-panel"
            aria-labelledby="project-files-heading"
          >
            <h2 id="project-files-heading">{t("Project files")}</h2>
            <p className="field-hint">
              {t(
                "Open the folder to add files. Your shared model library stays separate.",
              )}
            </p>
            <div className="project-root-path">
              <code>{project.folder}</code>
              <button
                className="icon-button"
                aria-label={t("Copy project folder path")}
                onClick={() => void copyPath(project.folder)}
              >
                {copied === project.folder ? (
                  <Check size={16} />
                ) : (
                  <Copy size={16} />
                )}
              </button>
            </div>
            <ul className="project-folder-list">
              {template.folders.map((folder) => {
                const separator = project.folder.includes("\\") ? "\\" : "/";
                const path = `${project.folder}${separator}${folder.path.replaceAll("/", separator)}`;
                return (
                  <li key={folder.path}>
                    <FolderOpen size={17} aria-hidden="true" />
                    <div>
                      <code>{folder.path}/</code>
                      <span>{t(folder.description)}</span>
                    </div>
                    <button
                      className="icon-button"
                      aria-label={t("Copy {value0} path", {
                        value0: folder.path,
                      })}
                      onClick={() => void copyPath(path)}
                    >
                      {copied === path ? (
                        <Check size={16} />
                      ) : (
                        <Copy size={16} />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
            {copied && (
              <p className="field-hint" role="status">
                {t("Path copied.")}
              </p>
            )}
            {error && (
              <p className="error-inline" role="alert">
                {error}
              </p>
            )}
          </section>
          <section
            className="project-overview-panel"
            aria-label={t("Downloaded project files")}
          >
            <ProjectDownloads projectId={project.id} />
          </section>
        </div>
      )}
    </main>
  );
}
