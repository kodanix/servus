import { t } from "../shared/i18n";
import { AlertCircle, LoaderCircle, Menu as MenuIcon, X } from "lucide-react";
import { lazy, Suspense, useState, useEffect } from "react";
import { api, errorMessage } from "../shared/api/client";
import { DesktopWelcome } from "../features/desktop/DesktopWelcome";
import { DesktopUpdates } from "../features/desktop/DesktopUpdates";
import { useDesktopQuickCapture } from "../features/desktop/DesktopQuickCapture";
import { CommandPalette, type SearchTarget } from "./components/CommandPalette";
import { saveDocumentDraft } from "../features/chat/documentDraft";

import type { Project } from "../shared/api/types";
import type { WorkspacePage } from "../shared/navigation";

import { OutputPreview } from "../features/images/components/OutputPreview";
import { Studio } from "../features/images/Studio";
import { ImportModel } from "../features/models/components/ImportModel";
import { ModelsPage } from "../features/models/ModelsPage";
import { NewProject } from "../features/projects/components/NewProject";
import { ProjectSettings } from "../features/projects/components/ProjectSettings";
import { ProjectsPage } from "../features/projects/ProjectsPage";
import { ProjectShell } from "../features/projects/ProjectShell";
import { TrainPage } from "../features/training/TrainPage";

import { Modal } from "../shared/ui/Modal";
import { AppSettings } from "./components/AppSettings";
import { TaskStatus } from "./components/TaskStatus";
import { Sidebar } from "./components/Sidebar";
import { TitleBar } from "./components/TitleBar";
import { selectChat } from "../features/chat/selectedChat";
import { startChatWith } from "../features/chat/startChatWith";
import { projectsApi } from "../features/projects/api";
import { FilesPage } from "../features/files/FilesPage";

import "../features/automation/automation.css";
import "../features/chat/text.css";
import { InsightsPage } from "../features/insights/InsightsPage";
import { ActivityPage } from "../features/workspace/ActivityPage";

import { useWorkspaceController } from "./useWorkspaceController";
import "../styles/integrations.css";
const ExtensionsPage = lazy(() =>
  import("../features/extensions/ExtensionsPage").then((module) => ({
    default: module.ExtensionsPage,
  })),
);
const ChatPage = lazy(() =>
  import("../features/chat/ChatPage").then((module) => ({
    default: module.ChatPage,
  })),
);
const AutomationPage = lazy(() =>
  import("../features/automation/AutomationPage").then((module) => ({
    default: module.AutomationPage,
  })),
);
const TaskPage = lazy(() =>
  import("../features/tasks/TaskPage").then((module) => ({
    default: module.TaskPage,
  })),
);

export default function App() {
  const [modelTask, setModelTask] = useState("");
  const [projectSectionVersion, setProjectSectionVersion] = useState(0);
  const [taskSession, setTaskSession] = useState(0);
  const [settingsSection, setSettingsSection] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const {
    projects,
    setProjects,
    models,
    textModelCount,
    system,
    loaded,
    connected,
    page,
    setPage,
    projectId,
    outputs,
    outputsLoading,
    draft,
    setDraft,
    modal,
    setModal,
    preview,
    setPreview,
    managedProject,
    setManagedProject,
    favoriteBusy,
    error,
    setError,
    submitting,
    setDismissed,
    refresh,
    beforeProjectChange,
    openProject,
    openActivityResult,
    generate,
    openFolder,
    toggleFavorite,
    projectSaved,
    projectsSaved,
    restoreProject,
    bulkImages,
    projectDeleted,
    project,
    useTrainedLora,
    activeJobs,
    failure,
    currentJob,
    activeModelCount,
  } = useWorkspaceController();
  useDesktopQuickCapture(() => {
    setModal(null);
    setPage("text");
  });
  function navigateFeature(target: string, identity?: string) {
    if (
      ["documents", "code", "connections", "projects"].includes(target) &&
      identity
    ) {
      const selected = projects.find((item) => item.id === identity);
      if (selected) {
        if (target !== "projects")
          localStorage.setItem(`servus.project.section.${identity}`, target);
        openProject(selected);
        setProjectSectionVersion((value) => value + 1);
      }
      return;
    }
    if (target === "automation-run" && identity) {
      localStorage.setItem("servus.open.automation", identity);
      setPage("automation");
      return;
    }
    if (
      [
        "tasks",
        "text",
        "projects",
        "models",
        "automation",
        "insights",
        "extensions",
        "train",
        "files",
      ].includes(target)
    )
      setPage(target as WorkspacePage);
  }
  /** A project the assistant made a moment ago may not be in the loaded list yet. */
  async function openMadeProject(id: string) {
    const known = projects.find((item) => item.id === id);
    try {
      openProject(known || (await api<Project>(`/projects/${id}`)));
      if (!known) void refresh();
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  /** Pictures always have a home: the newest picture project, or a first one. */
  async function openPictures() {
    const newest = projects
      .filter(
        (item) =>
          !item.archived &&
          (item.template_id || "text-to-image") === "text-to-image",
      )
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
    try {
      const target =
        newest ||
        (await projectsApi.create({
          name: t("My pictures"),
          parent_folder: null,
          template_id: "text-to-image",
        }));
      localStorage.setItem(`servus.project.section.${target.id}`, "images");
      openProject(target);
      if (!newest) void refresh();
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  async function askFor(prompt: string) {
    try {
      await startChatWith(prompt);
      setPage("text");
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  function openSearch(target: SearchTarget) {
    if (target.page === "settings") {
      setSettingsSection(target.id);
      setModal("settings");
    } else if (target.kind === "chat") {
      selectChat(target.id);
      setPage("text");
    } else if (target.kind === "task") {
      localStorage.setItem("servus.open.task", target.id);
      setTaskSession((value) => value + 1);
      setPage("tasks");
    } else if (target.kind === "document")
      navigateFeature("documents", target.project_id);
    else if (target.kind === "project") navigateFeature("projects", target.id);
    else navigateFeature(target.page);
  }
  async function askDocuments(
    documentIds: string[],
    question = t("Summarize these documents and cite the sources."),
  ) {
    if (!project) return;
    try {
      const chat = await api<{ id: string }>("/text/chats", {
        title: t("Ask my documents"),
        web_project_id: project.id,
      });
      saveDocumentDraft(chat.id, {
        project_id: project.id,
        document_ids: documentIds,
      });
      let drafts: Record<string, string> = {};
      try {
        drafts = JSON.parse(localStorage.getItem("servus.text.drafts") || "{}");
      } catch {
        /* Recover an unreadable draft preference. */
      }
      localStorage.setItem(
        "servus.text.drafts",
        JSON.stringify({ ...drafts, [chat.id]: question }),
      );
      selectChat(chat.id);
      setPage("text");
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  useEffect(() => {
    document.documentElement.dataset.section = page;
  }, [page]);
  useEffect(
    () => window.servusDesktop?.onOpenUpdates?.(() => setModal("about")),
    [setModal],
  );
  return (
    <div className="app-shell" data-menu={menuOpen ? "open" : undefined}>
      <TitleBar />
      <button
        className="icon-button menu-button"
        aria-label={t("Open menu")}
        aria-controls="sidebar"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen(true)}
      >
        <MenuIcon size={20} />
      </button>
      <button
        className="sidebar-backdrop"
        aria-label={t("Close menu")}
        tabIndex={menuOpen ? 0 : -1}
        onClick={() => setMenuOpen(false)}
      />
      {loaded && (
        <DesktopWelcome
          onDone={() => {
            setPage("text");
            void refresh();
          }}
        />
      )}
      <Sidebar
        page={page}
        connected={connected}
        system={system}
        jobs={activeJobs}
        modelCount={models.length + textModelCount}
        setPage={(next) => {
          setPage(next);
          setMenuOpen(false);
        }}
        onSettings={() => {
          setSettingsSection("");
          setModal("settings");
        }}
        taskStatus={<TaskStatus jobs={activeJobs} refresh={refresh} />}
        searchAction={<CommandPalette onOpen={openSearch} />}
      />
      <div className="main-shell">
        {!connected && (
          <div className="connection-banner" role="alert">
            <AlertCircle size={16} />
            {t(
              "The local app is disconnected. Keep Servus running; we’ll reconnect automatically.",
            )}
            <button onClick={() => void refresh()}>{t("Retry")}</button>
          </div>
        )}
        <div className="page-transition" key={page}>
          {!loaded ? (
            <div className="loading-screen">
              <LoaderCircle className="spin" />
              {t("Opening your workspace…")}
            </div>
          ) : page === "projects" ? (
            <ProjectsPage
              onRestore={(project) => void restoreProject(project)}
              projects={projects}
              system={system}
              onNew={() => setModal("project")}
              onPictures={openPictures}
              onAsk={(prompt) => void askFor(prompt)}
              onNavigate={setPage}
              onOpen={openProject}
              onManage={setManagedProject}
              beforeChange={beforeProjectChange}
              onUpdated={projectsSaved}
              onDeleted={projectDeleted}
            />
          ) : page === "tasks" ? (
            <Suspense
              fallback={
                <div className="loading-screen">
                  <LoaderCircle className="spin" />
                </div>
              }
            >
              <TaskPage
                key={taskSession}
                initialProjectId={projectId || undefined}
                onNavigate={navigateFeature}
              />
            </Suspense>
          ) : page === "files" ? (
            <FilesPage onChat={() => setPage("text")} />
          ) : page === "models" ? (
            <ModelsPage
              initialTask={modelTask}
              models={models}
              onAdd={() => setModal("model")}
              onUpdated={() => void refresh()}
              onChat={() => setPage("text")}
            />
          ) : page === "activity" ? (
            <ActivityPage
              onOpen={openActivityResult}
              onReturn={() => {
                localStorage.setItem("servus.insights.tab", "tools");
                setPage("insights");
              }}
            />
          ) : page === "insights" ? (
            <InsightsPage
              onText={() => setPage("text")}
              onActivity={() => setPage("activity")}
            />
          ) : page === "extensions" ? (
            <Suspense
              fallback={
                <div className="loading-screen">
                  <LoaderCircle className="spin" />
                  {t("Opening extensions…")}
                </div>
              }
            >
              <ExtensionsPage
                onChat={(chatId, modelId) => {
                  localStorage.setItem("servus.text.model", modelId);
                  selectChat(chatId);
                  setPage("text");
                }}
              />
            </Suspense>
          ) : page === "text" ? (
            <Suspense
              fallback={
                <div className="loading-screen">
                  <LoaderCircle className="spin" />
                  {t("Opening chat workspace…")}
                </div>
              }
            >
              <ChatPage
                onNavigate={(target) =>
                  target.startsWith("project:")
                    ? void openMadeProject(target.slice(8))
                    : setPage(target as WorkspacePage)
                }
              />
            </Suspense>
          ) : page === "automation" ? (
            <Suspense
              fallback={
                <div className="loading-screen">
                  <LoaderCircle className="spin" />
                  {t("Opening the workflow editor…")}
                </div>
              }
            >
              <AutomationPage
                models={models}
                projects={projects}
                projectId={projectId}
                onChanged={() => void refresh()}
                onNewProject={() => setModal("project")}
                onOpenProject={openProject}
              />
            </Suspense>
          ) : page === "train" ? (
            <TrainPage
              projects={projects}
              models={models}
              projectId={projectId}
              onAddModel={() => setModal("model")}
              onNewProject={() => setModal("project")}
              onChanged={() => void refresh()}
              onUse={(run) => void useTrainedLora(run)}
            />
          ) : project ? (
            <ProjectShell
              key={`${project.id}-${projectSectionVersion}`}
              project={project}
              onBack={() => setPage("projects")}
              onManage={() => setManagedProject(project)}
              onOpenFolder={openFolder}
              onModels={(task) => {
                setModelTask(task);
                localStorage.setItem("servus.models.section", "database");
                setPage("models");
              }}
              onAutomation={() => setPage("automation")}
              onAskDocuments={(ids, question) =>
                void askDocuments(ids, question)
              }
              onTasks={() => setPage("tasks")}
            >
              <Studio
                key={project.id}
                project={project}
                outputs={outputs}
                outputsLoading={outputsLoading}
                currentJob={currentJob}
                models={models}
                system={system}
                draft={draft}
                submitting={submitting}
                setDraft={setDraft}
                setPreview={setPreview}
                generate={generate}
                onAddModel={() => setModal("model")}
                onModelsChanged={() => void refresh()}
                onFavorite={(output) => void toggleFavorite(output)}
                favoriteBusy={favoriteBusy}
                onBulkImages={bulkImages}
              />
            </ProjectShell>
          ) : (
            <main className="page">
              <h1>{t("Choose a project")}</h1>
              <button
                className="button primary"
                onClick={() => setPage("projects")}
              >
                {t("Your projects")}
              </button>
            </main>
          )}
        </div>
      </div>
      {(error || failure) && (
        <div className="toast error-toast" role="alert">
          <AlertCircle size={19} />
          <span>{error || t(failure?.message || "")}</span>
          <button
            className="icon-button"
            aria-label={t("Dismiss error")}
            onClick={() => {
              setError("");
              if (failure) {
                setDismissed((value) => new Set([...value, failure.id]));
                void api(`/jobs/${failure.id}/dismiss`, {}).catch(() => {});
              }
            }}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {modal === "project" && (
        <NewProject
          defaultFolder={system?.projects_dir || ""}
          onClose={() => setModal(null)}
          onCreated={(created) => {
            setProjects((value) => [created, ...value]);
            if (page !== "train" && page !== "automation") openProject(created);
            setModal(null);
            void refresh();
          }}
        />
      )}
      {modal === "model" && (
        <ImportModel
          onClose={() => setModal(null)}
          onImported={() => void refresh()}
        />
      )}
      {modal === "settings" && (
        <AppSettings
          version={system?.version}
          initialSection={settingsSection}
          onClose={() => setModal(null)}
          onAbout={() => setModal("about")}
        />
      )}
      {modal === "about" && (
        <Modal
          title={t("Small app. Open possibilities.")}
          onClose={() => setModal(null)}
        >
          <div className="about-content">
            <DesktopUpdates />
            <img src="/mascot.png" alt={t("Servus")} />
            <p>
              {t(
                "Servus — Latin for “servant” — is an open-source, local model workspace. Create projects, bring your models, write and chat, and keep what you make.",
              )}
            </p>
            <dl>
              <div>
                <dt>{t("Application license")}</dt>
                <dd>{t("MIT")}</dd>
              </div>
              <div>
                <dt>{t("Interface")}</dt>
                <dd>{t("React + TypeScript")}</dd>
              </div>
              <div>
                <dt>{t("Image engine")}</dt>
                <dd>{t("Diffusers + PyTorch")}</dd>
              </div>
              <div>
                <dt>{t("Text engine")}</dt>
                <dd>{t("Transformers + PyTorch")}</dd>
              </div>
              <div>
                <dt>{t("Installed base models")}</dt>
                <dd>{activeModelCount}</dd>
              </div>
            </dl>
            <p className="muted">
              {t(
                "All application source is included. Model weights retain their own licenses. NVIDIA acceleration uses the NVIDIA runtime; CPU operation is also available.",
              )}
            </p>
            <p className="field-hint">
              {t(
                "No analytics or Servus subscription. Local models run on this computer. Optional API connections send selected chat content to the provider you choose. Model searches, downloads and workspace preparation use their declared sources.",
              )}
            </p>
          </div>
        </Modal>
      )}
      {preview && (
        <OutputPreview
          output={preview}
          onFavorite={() => void toggleFavorite(preview)}
          favoriteBusy={favoriteBusy.has(preview.id)}
          onClose={() => setPreview(null)}
          onReuse={() => {
            if (!preview.request) return;
            setDraft((current) => ({
              ...current,
              ...preview.request,
              ...(preview.seed !== null ? { seed: preview.seed } : {}),
            }));
            setPreview(null);
          }}
        />
      )}
      {managedProject && (
        <ProjectSettings
          project={managedProject}
          onClose={() => setManagedProject(null)}
          onSaved={projectSaved}
          beforeChange={beforeProjectChange}
          onDeleted={projectDeleted}
        />
      )}
    </div>
  );
}
