import { ArrowLeft, FolderOpen, Settings2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { Project } from "../../shared/api/types";
import { t } from "../../shared/i18n";
import { useAdvancedFeatures } from "../../shared/lib/advancedFeatures";
import { readPreference } from "../../shared/lib/preferences";
import { Tabs } from "../../shared/ui/Tabs";
import { ConnectionsPanel } from "../connections/ConnectionsPanel";
import { DocumentsPanel } from "../documents";
import { RepositoryPanel } from "../repositories/RepositoryPanel";
import { ProjectOverview } from "./components/ProjectOverview";
import "./templates.css";
import { ProjectWorkspace } from "./workspace/ProjectWorkspace";

const SECTIONS = [
  "images",
  "documents",
  "overview",
  "workspace",
  "code",
  "connections",
] as const;
type Section = (typeof SECTIONS)[number];
/** For people who bring their own code and services. */
const TECHNICAL: Section[] = ["workspace", "code", "connections"];

export function ProjectShell({
  project,
  children,
  onBack,
  onManage,
  onOpenFolder,
  onModels,
  onAutomation,
  onAskDocuments,
  onTasks,
}: {
  project: Project;
  children: ReactNode;
  onBack: () => void;
  onManage: () => void;
  onOpenFolder: () => void;
  onModels: (task: string) => void;
  onAutomation: () => void;
  onAskDocuments: (documentIds: string[], question?: string) => void;
  onTasks: () => void;
}) {
  const advanced = useAdvancedFeatures();
  const remembered = `servus.project.section.${project.id}`;
  const pictures =
    !project.template_id || project.template_id === "text-to-image";
  const [section, setSection] = useState<Section>(() => {
    const saved = readPreference(remembered) as Section;
    return SECTIONS.includes(saved) ? saved : pictures ? "images" : "overview";
  });
  const [workspaceId, setWorkspaceId] = useState("");
  const labels: Record<Section, string> = {
    images: t("Pictures"),
    documents: t("Documents"),
    overview: t("Overview"),
    workspace: t("Workspace"),
    code: t("Code"),
    connections: t("Connections"),
  };
  const open = (next: Section) => {
    setSection(next);
    localStorage.setItem(remembered, next);
  };
  // A template that needs its own tools shows them, whatever the settings say.
  const shown = SECTIONS.filter(
    (id) => advanced || !pictures || !TECHNICAL.includes(id) || id === section,
  );
  return (
    <div className="project-shell">
      <header className="project-bar">
        <button
          className="icon-button"
          aria-label={t("Back to Create")}
          title={t("Back to Create")}
          onClick={onBack}
        >
          <ArrowLeft size={19} />
        </button>
        <h1 title={project.name}>{project.name}</h1>
        <Tabs
          label={t("Project sections")}
          idPrefix="project"
          value={section}
          onChange={open}
          items={shown.map((id) => ({ id, label: labels[id] }))}
        />
        <button
          className="icon-button"
          aria-label={t("Open folder")}
          title={t("Open folder")}
          onClick={onOpenFolder}
        >
          <FolderOpen size={19} />
        </button>
        <button
          className="icon-button"
          aria-label={t("Project settings")}
          title={t("Project settings")}
          onClick={onManage}
        >
          <Settings2 size={19} />
        </button>
      </header>
      <div
        className="project-section"
        role="tabpanel"
        id={`project-panel-${section}`}
        aria-labelledby={`project-tab-${section}`}
        key={section}
      >
        {section === "images" ? (
          children
        ) : section === "documents" ? (
          <DocumentsPanel projectId={project.id} onAsk={onAskDocuments} />
        ) : section === "code" ? (
          <RepositoryPanel
            projectId={project.id}
            onWorkspace={(id) => {
              setWorkspaceId(id);
              setSection("workspace");
            }}
          />
        ) : section === "connections" ? (
          <ConnectionsPanel projectId={project.id} onTasks={onTasks} />
        ) : section === "workspace" ? (
          <ProjectWorkspace
            projectId={project.id}
            initialWorkspaceId={workspaceId}
          />
        ) : (
          <ProjectOverview
            project={project}
            onImages={() => open("images")}
            onWorkspace={() => open("workspace")}
            onModels={onModels}
            onAutomation={onAutomation}
          />
        )}
      </div>
    </div>
  );
}
