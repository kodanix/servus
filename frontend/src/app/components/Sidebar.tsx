import { t } from "../../shared/i18n";
import type { ReactNode } from "react";
import type { WorkspacePage } from "../../shared/navigation";
import { Cpu, Folder, Plus, Settings } from "lucide-react";
import { FeatureIcon, featureTone } from "../../shared/ui/FeatureIcon";
import { ComputerLoad } from "../../features/workspace/ComputerLoad";
import {
  ADVANCED_PAGES,
  useAdvancedFeatures,
} from "../../shared/lib/advancedFeatures";

import type { Project, System } from "../../shared/api/types";
export function Sidebar({
  projects,
  modelCount,
  system,
  page,
  projectId,
  connected,
  setPage,
  setModal,
  openProject,
  taskStatus,
  searchAction,
}: {
  taskStatus: ReactNode;
  searchAction: ReactNode;
  projects: Project[];
  /** Installed chat and image models together. */
  modelCount: number;
  system: System | null;
  page: WorkspacePage;
  projectId: string | null;
  connected: boolean;
  setPage: (page: WorkspacePage) => void;
  setModal: (modal: "project" | "model" | "about" | "settings" | null) => void;
  openProject: (project: Project) => void;
}) {
  const advanced = useAdvancedFeatures();
  return (
    <aside className="sidebar">
      <button
        className="brand"
        onClick={() => setPage("text")}
        aria-label={t("Servus home")}
      >
        <img src="/mark.png" alt="" />
        <span>
          {t("servus")}
          <span className="brand-period">.</span>
        </span>
      </button>
      <div className="workspace-label">
        {t("YOUR WORKSPACE")}
        <span>{t("LOCAL")}</span>
      </div>
      <nav aria-label={t("Main navigation")}>
        {searchAction}
        {(
          [
            { id: "text", label: t("Chat"), icon: "chat" },
            {
              id: "projects",
              label: t("Projects"),
              icon: "projects",
              count: projects.length,
            },
            { id: "tasks", label: t("Tasks"), icon: "tasks" },
            { id: "train", label: t("Train"), icon: "train" },
            {
              id: "automation",
              label: t("Automation"),
              icon: "automation",
              beta: true,
            },
            {
              id: "models",
              label: t("Models"),
              icon: "models",
              count: modelCount,
            },
            {
              id: "extensions",
              label: t("Extensions"),
              icon: "extensions",
            },
          ] as const
        )
          .filter(
            (item) =>
              advanced ||
              item.id === page ||
              !(ADVANCED_PAGES as readonly string[]).includes(item.id),
          )
          .map((item) => {
            return (
              <button
                key={item.id}
                title={item.label}
                aria-label={item.label}
                data-tone={featureTone(item.icon)}
                aria-current={
                  page === item.id ||
                  (item.id === "projects" && page === "studio")
                    ? "page"
                    : undefined
                }
                className={`nav-item ${page === item.id || (item.id === "projects" && page === "studio") ? "active" : ""}`}
                onClick={() => setPage(item.id)}
              >
                <FeatureIcon name={item.icon} />
                {item.label}
                {"count" in item && <span>{item.count}</span>}
                {"beta" in item && (
                  <span className="beta-badge">{t("BETA")}</span>
                )}
              </button>
            );
          })}
      </nav>
      <div className="sidebar-section-heading">
        <span>{t("RECENT PROJECTS")}</span>
        <button
          className="icon-button"
          aria-label={t("New project")}
          onClick={() => setModal("project")}
        >
          <Plus size={16} />
        </button>
      </div>
      <div className="project-nav">
        {projects.slice(0, 12).map((item) => (
          <button
            key={item.id}
            className={`project-link ${page === "studio" && projectId === item.id ? "selected" : ""}`}
            onClick={() => openProject(item)}
          >
            <Folder size={16} />
            <span>{item.name}</span>
          </button>
        ))}
        {projects.length === 0 && (
          <p className="sidebar-empty">{t("Your ideas will live here.")}</p>
        )}
      </div>
      <button className="sidebar-new" onClick={() => setModal("project")}>
        <Plus size={16} />
        {t("New project")}
      </button>
      <div className="sidebar-bottom">
        <div className="load-counters">
          <ComputerLoad connected={connected} application />
          <ComputerLoad connected={connected} />
        </div>
        <button
          className="sidebar-device"
          data-tone={featureTone("insights")}
          aria-label={t("Insights")}
          aria-current={page === "insights" ? "page" : undefined}
          title={t("Insights")}
          onClick={() => setPage("insights")}
        >
          <span className="device-status">
            <span
              className={`status-light ${!connected ? "offline" : ""}`}
              aria-hidden="true"
            />
            <span>{connected ? t("Running locally") : t("Disconnected")}</span>
            <Cpu size={18} aria-hidden="true" />
          </span>
          <span className="device-details">
            {system?.device.replace("NVIDIA GeForce ", "") ||
              t("Checking your device…")}
            {system?.vram_gb
              ? t(" · {value0} GB", { value0: Math.round(system.vram_gb) })
              : ""}
          </span>
        </button>
        <div className="sidebar-utilities">
          {taskStatus}
          <button
            className="app-settings-button"
            aria-label={t("App settings")}
            title={t("Settings")}
            onClick={() => setModal("settings")}
          >
            <Settings size={18} />
            <span>{t("Settings")}</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
