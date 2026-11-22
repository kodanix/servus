import { getLocale, t } from "../../shared/i18n";
import { serverText } from "../../shared/i18n/messages";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckSquare,
  Clock3,
  FileText,
  Languages,
  ListChecks,
  LoaderCircle,
  Pause,
  Pin,
  Play,
  Plus,
  RotateCw,
  Save,
  Search,
  Sparkles,
  Table2,
  Workflow,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage } from "../../shared/api/client";
import { changed, subscribeChanges } from "../../shared/api/changes";
import type { Project } from "../../shared/api/types";

import { statusLabel } from "../../shared/lib/status";
import { Modal } from "../../shared/ui/Modal";
import { Select } from "../../shared/ui/Select";
import { uploadDocument } from "../documents/api";
import { TaskForm } from "./TaskForm";
import { TaskResult } from "./TaskResults";
import { blankTask, taskDefinition } from "./types";
import type {
  InputGrant,
  SavedTask,
  TaskDefinition,
  TaskDocument,
  TaskKind,
  TaskModel,
  TaskMcpTool,
  TaskNavigation,
  TaskRun,
  TaskTemplate,
} from "./types";
import "./tasks.css";

const icons = {
  writing: FileText,
  translation: Languages,
  document_answer: BookOpen,
  document_compare: ListChecks,
  notes: CheckSquare,
  proposal: Sparkles,
  table_review: Table2,
  receipt_review: FileText,
  recurring_report: Clock3,
  workflow: Workflow,
};
const active = (run: TaskRun) => ["queued", "running"].includes(run.status);

export function TaskPage({
  onNavigate,
  initialProjectId,
}: {
  onNavigate?: TaskNavigation;
  initialProjectId?: string;
}) {
  const [templates, setTemplates] = useState<TaskTemplate[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [models, setModels] = useState<TaskModel[]>([]);
  const [mcpTools, setMcpTools] = useState<TaskMcpTool[]>([]);
  const [workflows, setWorkflows] = useState<{ id: string; name: string }[]>(
    [],
  );
  const [tasks, setTasks] = useState<SavedTask[]>([]);
  const [runs, setRuns] = useState<TaskRun[]>([]);
  const [documents, setDocuments] = useState<TaskDocument[]>([]);
  const [grants, setGrants] = useState<InputGrant[]>([]);
  const [connections, setConnections] = useState<
    { id: string; name: string; enabled: boolean; has_secret?: boolean }[]
  >([]);
  const [repositories, setRepositories] = useState<
    { id: string; name: string; source_enabled: boolean }[]
  >([]);
  const [draft, setDraft] = useState<TaskDefinition>(() =>
    blankTask(initialProjectId),
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [selectedRun, setSelectedRun] = useState<TaskRun | null>(null);
  const [comparison, setComparison] = useState<TaskRun | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState(initialProjectId || "");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [remove, setRemove] = useState<SavedTask | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [requestedTask] = useState(() =>
    localStorage.getItem("servus.open.task"),
  );
  const openedRequestedTask = useRef(false);
  const selection = useRef({
    selectedRun,
    comparison,
    projectId: draft.project_id,
  });
  selection.current = { selectedRun, comparison, projectId: draft.project_id };
  const showError = useCallback(
    (error: unknown) => setError(errorMessage(error)),
    [],
  );
  const refreshRuns = useCallback(async () => {
    const [nextTasks, nextRuns] = await Promise.all([
      api<SavedTask[]>("/tasks"),
      api<TaskRun[]>("/tasks/runs"),
    ]);
    setTasks(nextTasks);
    setRuns(nextRuns);
  }, []);
  const refreshSources = useCallback(
    async (projectId: string, signal?: AbortSignal) => {
      if (!projectId) return;
      const [nextDocuments, nextGrants, nextConnections, nextRepositories] =
        await Promise.all([
          api<TaskDocument[]>(
            `/projects/${projectId}/documents`,
            undefined,
            undefined,
            signal,
          ),
          api<InputGrant[]>(
            `/tasks/sources?project_id=${projectId}`,
            undefined,
            undefined,
            signal,
          ),
          api<
            {
              id: string;
              name: string;
              enabled: boolean;
              has_secret?: boolean;
            }[]
          >(
            `/connections?project_id=${projectId}`,
            undefined,
            undefined,
            signal,
          ),
          api<{ id: string; name: string; source_enabled: boolean }[]>(
            `/repositories?project_id=${projectId}`,
            undefined,
            undefined,
            signal,
          ),
        ]);
      if (!signal?.aborted) {
        setDocuments(nextDocuments);
        setGrants(nextGrants);
        setConnections(nextConnections);
        setRepositories(nextRepositories);
      }
    },
    [],
  );
  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      api<TaskTemplate[]>(
        "/tasks/templates",
        undefined,
        undefined,
        controller.signal,
      ),
      api<Project[]>("/projects", undefined, undefined, controller.signal),
      api<TaskModel[]>("/text/models", undefined, undefined, controller.signal),
      api<TaskModel[]>(
        "/providers/models",
        undefined,
        undefined,
        controller.signal,
      ),
      api<{ id: string; name: string }[]>(
        "/automations",
        undefined,
        undefined,
        controller.signal,
      ),
      refreshRuns(),
    ])
      .then(([nextTemplates, nextProjects, local, remote, nextWorkflows]) => {
        if (controller.signal.aborted) return;
        setTemplates(nextTemplates);
        setProjects(nextProjects);
        setModels([...local, ...remote]);
        setWorkflows(nextWorkflows);
        setDraft((value) => ({
          ...value,
          project_id:
            value.project_id ||
            nextProjects.find((project) => !project.archived)?.id ||
            "",
          model_id: value.model_id || local[0]?.id || null,
        }));
      })
      .catch((error) => {
        if (!controller.signal.aborted) showError(error);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [refreshRuns, showError]);
  useEffect(() => {
    const controller = new AbortController();
    setDocuments([]);
    setGrants([]);
    setConnections([]);
    setRepositories([]);
    void refreshSources(draft.project_id, controller.signal).catch((error) => {
      if (!controller.signal.aborted) showError(error);
    });
    return () => controller.abort();
  }, [draft.project_id, refreshSources, showError]);
  useEffect(() => {
    const controller = new AbortController();
    setMcpTools([]);
    if (draft.model_id)
      void api<TaskMcpTool[]>(
        `/connections/mcp-tools?model_id=${encodeURIComponent(draft.model_id)}`,
        undefined,
        undefined,
        controller.signal,
      )
        .then(setMcpTools)
        .catch((error) => {
          if (!controller.signal.aborted) showError(error);
        });
    return () => controller.abort();
  }, [draft.model_id, showError]);
  useEffect(
    () =>
      subscribeChanges((change) => {
        if (changed(change, ["task", "task_run"]))
          void refreshRuns().catch(showError);
        if (
          changed(change, [
            "document",
            "task_source",
            "mail_connection",
            "repository",
          ])
        )
          void refreshSources(selection.current.projectId).catch(showError);
        for (const slot of ["selectedRun", "comparison"] as const) {
          const run = selection.current[slot];
          if (
            run &&
            (changed(change, ["task_run"], run.id) ||
              (active(run) && changed(change, ["job"], run.job_id)))
          ) {
            void api<TaskRun>(`/tasks/runs/${run.id}`)
              .then((next) => {
                if (selection.current[slot]?.id === next.id)
                  (slot === "selectedRun" ? setSelectedRun : setComparison)(
                    next,
                  );
              })
              .catch(showError);
          }
        }
      }),
    [refreshRuns, refreshSources, showError],
  );

  function newTask(kind: TaskKind) {
    setDraft({
      ...blankTask(filter || draft.project_id, kind),
      name: templates.find((item) => item.id === kind)?.name || "",
      model_id: models[0]?.id || null,
    });
    setSelectedId(null);
    setSelectedRun(null);
    setComparison(null);
    setEditing(true);
    setError("");
  }
  function openTask(task: SavedTask, runId?: string) {
    setSelectedId(task.id);
    setDraft(taskDefinition(task));
    setEditing(true);
    setSelectedRun(null);
    setComparison(null);
    setError("");
    const last = runs.find((run) => run.task_id === task.id);
    if (runId || last) void openRun(runId || last!.id);
  }
  async function openRun(id: string, compare = false) {
    try {
      const run = await api<TaskRun>(`/tasks/runs/${id}`);
      (compare ? setComparison : setSelectedRun)(run);
    } catch (error) {
      showError(error);
    }
  }
  useEffect(() => {
    if (loading || !requestedTask || openedRequestedTask.current) return;
    openedRequestedTask.current = true;
    if (localStorage.getItem("servus.open.task") === requestedTask)
      localStorage.removeItem("servus.open.task");
    const task = tasks.find((item) => item.id === requestedTask);
    if (task) openTask(task);
    else showError(new Error(t("This saved task is no longer available.")));
  }, [loading, requestedTask, tasks]);
  async function perform(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (error) {
      showError(error);
    } finally {
      setBusy(false);
    }
  }
  async function save(runNow = false) {
    await perform(async () => {
      const saved = await api<SavedTask>(
        selectedId ? `/tasks/${selectedId}` : "/tasks",
        draft,
        selectedId ? "PUT" : "POST",
      );
      setSelectedId(saved.id);
      setDraft(taskDefinition(saved));
      if (runNow) {
        setSelectedRun(await api<TaskRun>(`/tasks/${saved.id}/run`, {}));
        setComparison(null);
      }
      await refreshRuns();
    });
  }
  const template = templates.find((item) => item.id === draft.kind);
  const taskRuns = runs.filter((run) => run.task_id === selectedId);
  const selectedTask = tasks.find((task) => task.id === selectedId);
  const visibleTasks = tasks.filter(
    (task) =>
      (!filter || task.project_id === filter) &&
      task.name.toLowerCase().includes(query.toLowerCase()),
  );
  const canRun =
    !!draft.name.trim() &&
    !!draft.project_id &&
    draft.enabled &&
    (!template?.requires_model || !!draft.model_id || !!draft.model_ref) &&
    (draft.kind !== "workflow" || !!draft.workflow_id) &&
    !taskRuns.some(active);
  const sourceProps = {
    mcpTools,
    projects,
    models,
    documents,
    grants,
    workflows,
    connections,
    repositories,
    template,
    busy,
    onNavigate,
  };

  return (
    <main className="page tasks-page">
      <header className="page-heading">
        <div>
          <h1>
            {editing
              ? draft.name || t("New task")
              : t("What would you like to do?")}
          </h1>
          <p className="muted">
            {editing
              ? t(
                  "Choose inputs once. Keep a repeatable task and review every result.",
                )
              : t(
                  "Turn your documents, ideas and recurring work into useful results.",
                )}
          </p>
        </div>
        {editing ? (
          <button className="button" onClick={() => setEditing(false)}>
            <ArrowLeft size={16} />
            {t("All tasks")}
          </button>
        ) : (
          <button className="button" onClick={() => newTask("writing")}>
            <Plus size={16} />
            {t("New task")}
          </button>
        )}
      </header>
      {error && (
        <div className="task-error" role="alert">
          <span>{error}</span>
          <button
            className="icon-button"
            aria-label={t("Dismiss error")}
            onClick={() => setError("")}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {loading ? (
        <div className="task-loading" role="status">
          <LoaderCircle className="spin" size={23} />
          <span className="sr-only">{t("Loading tasks")}</span>
        </div>
      ) : editing ? (
        <>
          <div className={`task-workbench ${selectedRun ? "has-result" : ""}`}>
            <section className="task-editor">
              <div className="task-editor-heading">
                <span className="task-eyebrow">
                  {t(template?.name || "Saved task")}
                </span>
                {selectedTask?.next_due_at && (
                  <span className="muted">
                    {t("Next: {time}", {
                      time: new Date(selectedTask.next_due_at).toLocaleString(
                        getLocale(),
                      ),
                    })}
                  </span>
                )}
              </div>
              <TaskForm
                {...sourceProps}
                value={draft}
                onChange={setDraft}
                editing={!!selectedId}
                onFolder={async (path) => {
                  await perform(async () => {
                    const source = await api<InputGrant>("/tasks/folders", {
                      project_id: draft.project_id,
                      path,
                    });
                    await refreshSources(draft.project_id);
                    setDraft((value) => ({
                      ...value,
                      input_sources: [
                        ...value.input_sources,
                        {
                          kind: "folder",
                          source_id: source.id,
                          query: "",
                          max_items: 25,
                        },
                      ],
                    }));
                  });
                }}
                onRevoke={(id) =>
                  void perform(async () => {
                    await api(`/tasks/sources/${id}/revoke`, {});
                    setDraft((value) => ({
                      ...value,
                      input_sources: value.input_sources.filter(
                        (source) => source.source_id !== id,
                      ),
                    }));
                    await refreshSources(draft.project_id);
                  })
                }
                onUpload={(file) =>
                  void perform(async () => {
                    const imported = await uploadDocument(
                      draft.project_id,
                      file,
                    );
                    setDraft((value) => ({
                      ...value,
                      document_ids: [
                        ...value.document_ids,
                        imported.document.id,
                      ],
                    }));
                    await refreshSources(draft.project_id);
                  })
                }
              />
              {selectedTask?.last_schedule_error && (
                <p className="task-error">
                  {serverText(selectedTask.last_schedule_error)}
                </p>
              )}
              <footer className="task-editor-actions">
                <button
                  className="button primary"
                  disabled={busy || !canRun}
                  onClick={() => void save(true)}
                >
                  {busy ? (
                    <LoaderCircle className="spin" size={16} />
                  ) : (
                    <Play size={16} />
                  )}
                  {t("Save and run")}
                </button>
                <button
                  className="button"
                  disabled={busy || !draft.name.trim() || !draft.project_id}
                  onClick={() => void save()}
                >
                  <Save size={16} />
                  {t("Save task")}
                </button>
                {selectedTask && (
                  <button
                    className="text-button"
                    disabled={busy}
                    onClick={() => {
                      setRemove(selectedTask);
                      setConfirmation("");
                    }}
                  >
                    {t("Remove saved task")}
                  </button>
                )}
              </footer>
            </section>
            {selectedRun && (
              <section className="task-output">
                <div className="task-inline-heading">
                  <h2>{t("Results")}</h2>
                  <Select
                    aria-label={t("Choose task run")}
                    value={selectedRun.id}
                    onValueChange={(id) => void openRun(id)}
                  >
                    {taskRuns.map((run) => (
                      <option value={run.id} key={run.id}>
                        {new Date(run.created_at).toLocaleString(getLocale())} ·{" "}
                        {statusLabel(run.status)}
                      </option>
                    ))}
                  </Select>
                </div>
                <TaskResult
                  run={selectedRun}
                  onError={showError}
                  onNavigate={onNavigate}
                  onCancel={() =>
                    void perform(async () => {
                      await api(`/tasks/runs/${selectedRun.id}/cancel`, {});
                    })
                  }
                  onRetry={() =>
                    void perform(async () => {
                      setSelectedRun(
                        await api<TaskRun>(
                          `/tasks/runs/${selectedRun.id}/retry`,
                          {},
                        ),
                      );
                      await refreshRuns();
                    })
                  }
                />
                {selectedRun.result && (
                  <div className="task-inline-heading">
                    <button
                      className="text-button"
                      onClick={() => {
                        setDraft({
                          ...blankTask(selectedRun.project_id),
                          name: t("Follow-up task"),
                          input_text:
                            selectedRun.result?.text.slice(0, 40000) || "",
                          model_id: draft.model_id,
                        });
                        setSelectedId(null);
                        setSelectedRun(null);
                        setComparison(null);
                      }}
                    >
                      <Plus size={14} />
                      {t("Use result in a new task")}
                    </button>
                    <Select
                      aria-label={t("Compare with another result")}
                      value={comparison?.id || ""}
                      onValueChange={(id) =>
                        id ? void openRun(id, true) : setComparison(null)
                      }
                    >
                      <option value="">{t("Compare results")}</option>
                      {taskRuns
                        .filter(
                          (run) =>
                            run.id !== selectedRun.id &&
                            run.status === "completed",
                        )
                        .map((run) => (
                          <option key={run.id} value={run.id}>
                            {new Date(run.created_at).toLocaleString(
                              getLocale(),
                            )}
                          </option>
                        ))}
                    </Select>
                  </div>
                )}
              </section>
            )}
          </div>
          {comparison && selectedRun && (
            <section className="task-comparison">
              <header className="task-inline-heading">
                <h2>{t("Compare results")}</h2>
                <button
                  className="icon-button"
                  aria-label={t("Close comparison")}
                  onClick={() => setComparison(null)}
                >
                  <X size={17} />
                </button>
              </header>
              <div>
                <TaskResult
                  run={selectedRun}
                  onError={showError}
                  onNavigate={onNavigate}
                  onCancel={() => {}}
                  onRetry={() => {}}
                />
                <TaskResult
                  run={comparison}
                  onError={showError}
                  onNavigate={onNavigate}
                  onCancel={() => {}}
                  onRetry={() => {}}
                />
              </div>
            </section>
          )}
        </>
      ) : (
        <>
          <section aria-label={t("Task templates")} className="task-templates">
            {templates.map((item) => {
              const Icon = icons[item.id];
              return (
                <button
                  key={item.id}
                  onClick={() => newTask(item.id)}
                  className={`task-template task-template-${item.id}`}
                >
                  <Icon size={21} />
                  <strong>{t(item.name)}</strong>
                  <span>{t(item.description)}</span>
                  <ArrowRight size={15} className="task-template-arrow" />
                </button>
              );
            })}
          </section>
          <section className="task-library">
            <header className="task-inline-heading">
              <h2>{t("Your tasks")}</h2>
              <div className="task-library-filters">
                <label className="task-search">
                  <Search size={15} />
                  <input
                    aria-label={t("Search tasks")}
                    placeholder={t("Search tasks")}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </label>
                <Select
                  value={filter}
                  onValueChange={setFilter}
                  aria-label={t("Project filter")}
                >
                  <option value="">{t("All projects")}</option>
                  {projects.map((project) => (
                    <option value={project.id} key={project.id}>
                      {project.name}
                    </option>
                  ))}
                </Select>
              </div>
            </header>
            {!visibleTasks.length ? (
              <div className="task-empty">
                <ListChecks size={28} />
                <h3>{t("Your useful routines start here")}</h3>
                <p>
                  {t(
                    "Pick a template above, add your inputs and save your first task.",
                  )}
                </p>
                {!projects.some((project) => !project.archived) &&
                  onNavigate && (
                    <button
                      className="button"
                      onClick={() => onNavigate("projects")}
                    >
                      {t("Create a project")}
                    </button>
                  )}
              </div>
            ) : (
              <div className="task-cards">
                {visibleTasks.map((task) => {
                  const Icon = icons[task.kind];
                  const recent = runs.find((run) => run.task_id === task.id);
                  return (
                    <article className="task-card" key={task.id}>
                      <button
                        className="task-card-open"
                        onClick={() => openTask(task)}
                      >
                        <Icon size={20} />
                        <div>
                          <strong>{task.name}</strong>
                          <span>
                            {
                              projects.find(
                                (project) => project.id === task.project_id,
                              )?.name
                            }
                          </span>
                        </div>
                        {task.pinned && <Pin size={14} />}
                      </button>
                      <p>
                        {task.schedule.enabled
                          ? task.next_due_at
                            ? t("Next: {time}", {
                                time: new Date(task.next_due_at).toLocaleString(
                                  getLocale(),
                                ),
                              })
                            : t("Schedule paused")
                          : t("Run when you need it")}
                      </p>
                      <footer>
                        {recent ? (
                          <span
                            className={`saved-task-status ${recent.status}`}
                          >
                            {active(recent) && (
                              <LoaderCircle size={13} className="spin" />
                            )}
                            {statusLabel(recent.status)}
                          </span>
                        ) : (
                          <span className="muted">{t("Ready to run")}</span>
                        )}
                        <button
                          className="text-button"
                          aria-label={
                            task.pinned ? t("Unpin task") : t("Pin task")
                          }
                          onClick={() =>
                            void perform(async () => {
                              await api(
                                `/tasks/${task.id}`,
                                {
                                  ...taskDefinition(task),
                                  pinned: !task.pinned,
                                },
                                "PUT",
                              );
                              await refreshRuns();
                            })
                          }
                        >
                          <Pin size={14} />
                        </button>
                        {task.schedule.enabled && (
                          <button
                            className="text-button"
                            title={t("Pause schedule")}
                            onClick={() =>
                              void perform(async () => {
                                await api(
                                  `/tasks/${task.id}`,
                                  {
                                    ...taskDefinition(task),
                                    schedule: {
                                      ...task.schedule,
                                      enabled: false,
                                    },
                                  },
                                  "PUT",
                                );
                                await refreshRuns();
                              })
                            }
                          >
                            <Pause size={14} />
                            {t("Pause")}
                          </button>
                        )}
                        <button
                          className="text-button"
                          onClick={() => openTask(task)}
                        >
                          {t("Open")}
                          <ArrowRight size={14} />
                        </button>
                      </footer>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
          {!!runs.length && (
            <section className="task-recents">
              <div className="task-inline-heading">
                <h2>{t("Recent results")}</h2>
                <button
                  className="icon-button"
                  aria-label={t("Refresh tasks")}
                  onClick={() => void refreshRuns().catch(showError)}
                >
                  <RotateCw size={15} />
                </button>
              </div>
              {runs
                .filter((run) => !filter || run.project_id === filter)
                .slice(0, 6)
                .map((run) => (
                  <button
                    key={run.id}
                    onClick={() => {
                      const task = tasks.find(
                        (task) => task.id === run.task_id,
                      );
                      if (task) {
                        openTask(task, run.id);
                      } else
                        void api<SavedTask>(`/tasks/${run.task_id}`)
                          .then((saved) => openTask(saved, run.id))
                          .catch(showError);
                    }}
                  >
                    <span className={`saved-task-status ${run.status}`}>
                      {statusLabel(run.status)}
                    </span>
                    <strong>{run.name}</strong>
                    <span>
                      {run.result_preview ||
                        serverText(run.message || "Preparing result")}
                    </span>
                    <time>
                      {new Date(run.created_at).toLocaleDateString(getLocale())}
                    </time>
                  </button>
                ))}
            </section>
          )}
        </>
      )}
      {remove && (
        <Modal title={t("Remove saved task")} onClose={() => setRemove(null)}>
          <p>
            {t(
              "This removes the saved task and stops its schedule. Past results remain in the project history.",
            )}
          </p>
          <label>
            {t("Type {name} to confirm", { name: remove.name })}
            <input
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
            />
          </label>
          <div className="task-editor-actions">
            <button className="button" onClick={() => setRemove(null)}>
              {t("Cancel")}
            </button>
            <button
              className="button danger"
              disabled={busy || confirmation !== remove.name}
              onClick={() =>
                void perform(async () => {
                  await api(`/tasks/${remove.id}/remove`, { confirmation });
                  setRemove(null);
                  setEditing(false);
                  setSelectedId(null);
                  await refreshRuns();
                })
              }
            >
              {t("Remove saved task")}
            </button>
          </div>
        </Modal>
      )}
    </main>
  );
}
