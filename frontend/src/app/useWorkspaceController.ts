import { t } from "../shared/i18n";
import type { WorkspacePage } from "../shared/navigation";
import { changed, subscribeChanges } from "../shared/api/changes";
import { useCallback, useEffect, useRef, useState } from "react";
import { useProjectGallery } from "../features/images/hooks/useProjectGallery";
import { modelsApi } from "../features/models/api";
import { projectsApi } from "../features/projects/api";
import { useProjectDraft } from "../features/projects/hooks/useProjectDraft";
import { jobsResource, useJobs } from "../shared/api/resources";

import { readPreference } from "../shared/lib/preferences";
import { api, errorMessage } from "../shared/api/client";
import type { Job, Model, Project, System } from "../shared/api/types";
import { emptyGeneration, isActive } from "../shared/api/types";

import type { TrainingRun } from "../features/training/types";

import { selectChat } from "../features/chat/selectedChat";
import { type ActivityJob } from "../features/workspace/ActivityPage";
function lastWorkspace(): WorkspacePage {
  const saved = readPreference("servus.page");
  return [
    "projects",
    "studio",
    "models",
    "train",
    "automation",
    "text",
    "insights",
    "extensions",
    "tasks",
    "files",
  ].includes(saved || "")
    ? (saved as WorkspacePage)
    : "text";
}

export function useWorkspaceController() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [models, setModels] = useState<Model[]>([]);
  const [textModelCount, setTextModelCount] = useState(0);
  const deletedProjects = useRef(new Set<string>());
  const jobState = useJobs();
  const jobs = jobState.data.filter(
    (item) => !item.project_id || !deletedProjects.current.has(item.project_id),
  );
  const [system, setSystem] = useState<System | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [connected, setConnected] = useState(true);
  const [page, setPage] = useState<WorkspacePage>(lastWorkspace);
  const [projectId, setProjectId] = useState<string | null>(null);

  const [modal, setModal] = useState<
    "project" | "model" | "about" | "settings" | null
  >(null);

  const [managedProject, setManagedProject] = useState<Project | null>(null);

  const [error, setError] = useState("");
  const {
    outputs,
    setOutputs,
    outputsLoading,
    preview,
    setPreview,
    favoriteBusy,
    outputEpoch,
    latestProject,
    toggleFavorite,
    bulkImages,
    refreshOutputs,
  } = useProjectGallery(projectId, () => refresh(), setError);
  const {
    draft,
    setDraft,
    draftRef,
    saveProjectDraft,
    beforeProjectChange,
    cancelDraftSave,
  } = useProjectDraft(
    projectId,
    models,
    managedProject?.id,
    deletedProjects,
    setError,
  );
  const [submitting, setSubmitting] = useState(false);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const initial = useRef(true);

  const refresh = useCallback(async (refreshJobs = true) => {
    try {
      if (refreshJobs) await jobsResource.refresh();
      const [nextProjects, nextModels, nextSystem, nextTextModels] =
        await Promise.all([
          projectsApi.list(),
          modelsApi.images(),
          api<System>("/system"),
          modelsApi.text().catch(() => null),
        ]);
      if (nextTextModels) setTextModelCount(nextTextModels.length);
      setProjects(
        nextProjects.filter((item) => !deletedProjects.current.has(item.id)),
      );
      setModels(nextModels);
      setSystem(nextSystem);
      setConnected(true);
      setLoaded(true);
      if (initial.current) {
        initial.current = false;
        const saved = nextProjects.find(
          (item) =>
            !item.archived &&
            item.id ===
              (localStorage.getItem("servus.project") ||
                localStorage.getItem("simpler.project")),
        );
        if (saved) {
          setProjectId(saved.id);
          setDraft({
            ...emptyGeneration,
            ...saved.draft,
            model_id:
              saved.draft.model_id ||
              nextModels.find((m) => m.kind === "model")?.id ||
              "",
          });
        }
      }
      await refreshOutputs();
    } catch {
      setConnected(false);
      setLoaded(true);
    }
  }, []);
  useEffect(() => {
    void refresh();
    return subscribeChanges((change) => {
      if (change.connected !== undefined) setConnected(change.connected);
      if (changed(change, ["project", "model", "output", "settings"]))
        void refresh(false);
    });
  }, [refresh]);
  useEffect(() => {
    if (loaded) localStorage.setItem("servus.page", page);
  }, [page, loaded]);

  function openProject(project: Project) {
    if (project.id === projectId) {
      setPage("studio");
      return;
    }
    // Capture unsaved text before moving to another project.
    if (projectId) {
      void saveProjectDraft(projectId, draftRef.current).catch((err) =>
        setError(errorMessage(err)),
      );
    }
    setOutputs([]);
    setProjectId(project.id);
    setPage("studio");
    localStorage.setItem("servus.project", project.id);
    setDraft({
      ...emptyGeneration,
      ...project.draft,
      model_id:
        project.draft.model_id ||
        models.find((m) => m.kind === "model")?.id ||
        "",
    });
  }
  function openActivityResult(job: ActivityJob) {
    const result = job.result || {};
    const chatId = result.chat_id || job.payload?.chat_id;
    if (chatId) {
      selectChat(String(chatId));
      setPage("text");
    } else if (job.kind === "task" || result.task_id) {
      if (result.task_id)
        localStorage.setItem("servus.open.task", String(result.task_id));
      setPage("tasks");
    } else if (job.kind === "benchmark" || job.kind === "hardware-benchmark") {
      localStorage.setItem("servus.insights.tab", "hardware");
      setPage("insights");
    } else if (job.kind === "catalog-refresh") {
      localStorage.setItem("servus.models.section", "database");
      setPage("models");
    } else if (result.path) {
      void api(`/jobs/${job.id}/open`, {}).catch((e) =>
        setError(errorMessage(e)),
      );
    } else if (job.kind === "train") {
      if (result.training_id)
        localStorage.setItem(
          "servus.open.training",
          String(result.training_id),
        );
      setPage("train");
    } else if (job.kind === "automation") {
      if (result.automation_run_id)
        localStorage.setItem(
          "servus.open.automation",
          String(result.automation_run_id),
        );
      setPage("automation");
    } else if (job.project_id && projects.some((p) => p.id === job.project_id))
      openProject(projects.find((p) => p.id === job.project_id)!);
    else if (job.kind.startsWith("text-")) setPage("text");
    else setPage("models");
  }
  async function generate() {
    if (!projectId || submitting || !draft.prompt.trim() || !draft.model_id)
      return;
    setSubmitting(true);
    setError("");
    try {
      await api<Job>(`/projects/${projectId}/generate`, draft);
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }
  async function openFolder() {
    try {
      await api(`/projects/${projectId}/open-folder`, {});
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  function projectSaved(updated: Project) {
    projectsSaved([updated]);
  }
  function projectsSaved(updated: Project[]) {
    setProjects((value) =>
      value.map((item) => updated.find((p) => p.id === item.id) || item),
    );
    setManagedProject(null);
    if (updated.some((p) => p.archived && p.id === projectId)) {
      latestProject.current = null;
      setPage("projects");
      setProjectId(null);
      setOutputs([]);
      localStorage.removeItem("servus.project");
      localStorage.removeItem("simpler.project");
    }
    void refresh();
  }
  async function restoreProject(project: Project) {
    try {
      const restored = await projectsApi.update(project.id, {
        archived: false,
      });
      projectSaved(restored);
      openProject(restored);
    } catch (error) {
      setError(errorMessage(error));
    }
  }

  function projectDeleted(id: string) {
    deletedProjects.current.add(id);
    outputEpoch.current++;
    setProjects((items) => items.filter((item) => item.id !== id));
    setManagedProject(null);
    setPreview(null);
    if (id === projectId) {
      cancelDraftSave();
      latestProject.current = null;
      setProjectId(null);
      setOutputs([]);
      setDraft(emptyGeneration);
    }
    for (const key of ["servus.project", "simpler.project"]) {
      if (localStorage.getItem(key) === id) localStorage.removeItem(key);
    }
    try {
      const training = JSON.parse(
        localStorage.getItem("servus.training.draft") || "{}",
      );
      if (training.project_id === id)
        localStorage.removeItem("servus.training.draft");
    } catch {
      /* An invalid old draft can be ignored. */
    }
    setPage("projects");
    void refresh();
  }
  const project = projects.find((item) => item.id === projectId);
  async function useTrainedLora(run: TrainingRun) {
    const target = projects.find((project) => project.id === run.project_id);
    if (!target || target.archived) {
      setError(
        t("Restore this training project from Projects before using its LoRA."),
      );
      return;
    }
    try {
      setModels(await modelsApi.images());
      openProject(target);
      setDraft((value) => ({
        ...value,
        model_id: run.model_id,
        lora_id: run.trained_model_id || null,
        lora_strength: 0.8,
      }));
    } catch (error) {
      setError(errorMessage(error));
    }
  }
  const activeJobs = jobs.filter(isActive);
  // A step of a chat or workflow tells about its failure there, not on every page.
  const failure = jobs.find(
    (job) =>
      job.status === "failed" &&
      !job.dismissed &&
      !dismissed.has(job.id) &&
      !job.parent_job_id &&
      !job.payload?.chat_id &&
      job.kind !== "chat-model-load",
  );
  const currentJob = activeJobs.find(
    (job) => job.project_id === projectId && job.kind === "generate",
  );
  const activeModelCount = models.filter(
    (model) => model.kind === "model",
  ).length;
  return {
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
  };
}
