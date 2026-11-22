import { t } from "../../shared/i18n";
import { useState, type ReactNode } from "react";
import type { Project } from "../../shared/api/types";
import { ProjectOverview } from "./components/ProjectOverview";
import { ProjectWorkspace } from "./workspace/ProjectWorkspace";
import "./templates.css";
import { DocumentsPanel } from "../documents";
import { RepositoryPanel } from "../repositories/RepositoryPanel";
import { ConnectionsPanel } from "../connections/ConnectionsPanel";
type Section =
  | "overview"
  | "images"
  | "workspace"
  | "documents"
  | "code"
  | "connections";

export function ProjectShell({
  project,
  children,
  onManage,
  onOpenFolder,
  onModels,
  onAutomation,
  onAskDocuments,
  onTasks,
}: {
  project: Project;
  children: ReactNode;
  onManage: () => void;
  onOpenFolder: () => void;
  onModels: (task: string) => void;
  onAutomation: () => void;
  onAskDocuments: (documentIds: string[], question?: string) => void;
  onTasks: () => void;
}) {
  const [section, setSection] = useState<Section>(() => {
    const saved = localStorage.getItem(`servus.project.section.${project.id}`);
    return saved &&
      [
        "overview",
        "images",
        "workspace",
        "documents",
        "code",
        "connections",
      ].includes(saved)
      ? (saved as Section)
      : !project.template_id || project.template_id === "text-to-image"
        ? "images"
        : "overview";
  });
  const [workspaceId, setWorkspaceId] = useState("");
  return (
    <>
      <nav className="project-sections" aria-label={t("Project sections")}>
        {(
          [
            ["overview", t("Overview")],
            ["images", t("Images")],
            ["workspace", t("Workspace")],
            ["documents", t("Documents")],
            ["code", t("Code")],
            ["connections", t("Connections")],
          ] as const
        ).map(([id, title]) => (
          <button
            key={id}
            className={`button ${section === id ? "primary" : "secondary"}`}
            aria-pressed={section === id}
            onClick={() => {
              setSection(id);
              localStorage.setItem(`servus.project.section.${project.id}`, id);
            }}
          >
            {title}
          </button>
        ))}
      </nav>
      {section === "images" ? (
        children
      ) : section === "documents" ? (
        <DocumentsPanel projectId={project.id} onAsk={onAskDocuments} />
      ) : section === "code" ? (
        <RepositoryPanel
          key={project.id}
          projectId={project.id}
          onWorkspace={(id) => {
            setWorkspaceId(id);
            setSection("workspace");
          }}
        />
      ) : section === "connections" ? (
        <ConnectionsPanel
          key={project.id}
          projectId={project.id}
          onTasks={onTasks}
        />
      ) : section === "workspace" ? (
        <ProjectWorkspace
          projectId={project.id}
          initialWorkspaceId={workspaceId}
        />
      ) : (
        <ProjectOverview
          project={project}
          onManage={onManage}
          onOpenFolder={onOpenFolder}
          onImages={() => setSection("images")}
          onWorkspace={() => setSection("workspace")}
          onModels={onModels}
          onAutomation={onAutomation}
        />
      )}
    </>
  );
}
