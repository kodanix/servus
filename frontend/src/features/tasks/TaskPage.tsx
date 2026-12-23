import { getLocale, t } from "../../shared/i18n";
import { serverText } from "../../shared/i18n/messages";
import {
  ArrowLeft,
  BookOpen,
  CheckSquare,
  Clock3,
  Ellipsis,
  FileText,
  Languages,
  ListChecks,
  LoaderCircle,
  Pause,
  Pin,
  Play,
  Plus,
  Sparkles,
  Table2,
  Trash2,
  Workflow,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage } from "../../shared/api/client";
import { changed, subscribeChanges } from "../../shared/api/changes";
import type { Project } from "../../shared/api/types";

import { statusLabel } from "../../shared/lib/status";
import { rememberedModel, usualModel } from "../../shared/lib/usualModel";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog";
import { Menu } from "../../shared/ui/Menu";
import { PageHeader } from "../../shared/ui/PageHeader";
import { SearchField } from "../../shared/ui/SearchField";
import { Select } from "../../shared/ui/Select";
import { Tile } from "../../shared/ui/Tile";
import { projectsApi } from "../projects/api";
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
const tones: Record<TaskKind, string> = {
  writing: "blue",
  translation: "orange",
  document_answer: "teal",
  document_compare: "teal",
  notes: "violet",
  proposal: "orange",
  table_review: "green",
  receipt_review: "amber",
  recurring_report: "violet",
  workflow: "rose",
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
  const [usual, setUsual] = useState("");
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
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [remove, setRemove] = useState<SavedTask | null>(null);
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
      api<{ default_model_id: string | null }>(
        "/assistant",
        undefined,
        undefined,
        controller.signal,
      ),
      refreshRuns(),
    ])
      .then((loaded) => {
        const [nextTemplates, nextProjects, local, remote] = loaded;
        const [, , , , nextWorkflows, assistant] = loaded;
        if (controller.signal.aborted) return;
        setTemplates(nextTemplates);
        setProjects(nextProjects);
        const available = [...local, ...remote];
        const usual = usualModel(
          available,
          rememberedModel(),
          assistant.default_model_id,
        );
        setModels(available);
        setUsual(usual);
        setWorkflows(nextWorkflows);
        setDraft((value) => ({
          ...value,
          project_id:
            value.project_id ||
            nextProjects.find(
              (project) => !project.archived && project.name === t("My tasks"),
            )?.id ||
            nextProjects.find((project) => !project.archived)?.id ||
            "",
          model_id: value.model_id || usual || null,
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
      ...blankTask(draft.project_id, kind),
      name: templates.find((item) => item.id === kind)?.name || "",
      model_id: usual || null,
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
  /** Results and files live in a project. Nobody has to make one first. */
  async function taskProject() {
    if (draft.project_id) return draft.project_id;
    const created = await projectsApi.create({
      name: t("My tasks"),
      parent_folder: null,
      template_id: "custom",
    });
    setProjects((value) => [created, ...value]);
    setDraft((value) => ({ ...value, project_id: created.id }));
    return created.id;
  }
  async function save(runNow = false) {
    await perform(async () => {
      const saved = await api<SavedTask>(
        selectedId ? `/tasks/${selectedId}` : "/tasks",
        { ...draft, project_id: await taskProject() },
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
  const visibleTasks = tasks
    .filter((task) => task.name.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned));
  const canRun =
    !!draft.name.trim() &&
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
      <PageHeader
        title={editing ? draft.name || t("New task") : t("Tasks")}
        description={
          editing
            ? undefined
            : t("Save things you do often. Servus can even do them by itself.")
        }
      >
        {editing && (
          <button
            className="button secondary"
            onClick={() => setEditing(false)}
          >
            <ArrowLeft size={16} />
            {t("All tasks")}
          </button>
        )}
      </PageHeader>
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
              {selectedTask?.next_due_at && (
                <p className="task-next">
                  <Clock3 size={16} />
                  {t("Next: {time}", {
                    time: new Date(selectedTask.next_due_at).toLocaleString(
                      getLocale(),
                    ),
                  })}
                </p>
              )}
              <TaskForm
                {...sourceProps}
                value={draft}
                onChange={setDraft}
                editing={!!selectedId}
                onFolder={async (path) => {
                  await perform(async () => {
                    const project_id = await taskProject();
                    const source = await api<InputGrant>("/tasks/folders", {
                      project_id,
                      path,
                    });
                    await refreshSources(project_id);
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
                    const project_id = await taskProject();
                    const imported = await uploadDocument(project_id, file);
                    setDraft((value) => ({
                      ...value,
                      document_ids: [
                        ...value.document_ids,
                        imported.document.id,
                      ],
                    }));
                    await refreshSources(project_id);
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
                  {t("Start")}
                </button>
                <button
                  className="button"
                  disabled={busy || !draft.name.trim()}
                  onClick={() => void save()}
                >
                  {t("Save for later")}
                </button>
                {selectedTask && (
                  <button
                    className="text-button"
                    disabled={busy}
                    onClick={() => setRemove(selectedTask)}
                  >
                    {t("Delete")}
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
          <section aria-label={t("New task")} className="tile-grid">
            {templates.map((item) => {
              const Icon = icons[item.id];
              return (
                <Tile
                  key={item.id}
                  icon={<Icon />}
                  tone={tones[item.id]}
                  title={t(item.name)}
                  text={t(item.description)}
                  onClick={() => newTask(item.id)}
                />
              );
            })}
          </section>
          {!!tasks.length && (
            <section className="task-library">
              <header className="task-inline-heading">
                <h2>{t("Your tasks")}</h2>
                {(tasks.length > 5 || query) && (
                  <SearchField
                    label={t("Search tasks")}
                    value={query}
                    onChange={setQuery}
                  />
                )}
              </header>
              <ul className="row-list">
                {visibleTasks.map((task) => {
                  const Icon = icons[task.kind];
                  const recent = runs.find((run) => run.task_id === task.id);
                  const change = (changes: Partial<TaskDefinition>) =>
                    void perform(async () => {
                      await api(
                        `/tasks/${task.id}`,
                        { ...taskDefinition(task), ...changes },
                        "PUT",
                      );
                      await refreshRuns();
                    });
                  return (
                    <li key={task.id}>
                      <button
                        className="row-open"
                        onClick={() => openTask(task)}
                      >
                        <span data-tone={tones[task.kind]}>
                          <Icon size={22} aria-hidden="true" />
                        </span>
                        <span>
                          <strong>{task.name}</strong>
                          <small>
                            {recent && active(recent)
                              ? statusLabel(recent.status)
                              : task.schedule.enabled && task.next_due_at
                                ? t("Next: {time}", {
                                    time: new Date(
                                      task.next_due_at,
                                    ).toLocaleString(getLocale()),
                                  })
                                : recent
                                  ? t("Last time: {status}", {
                                      status: statusLabel(recent.status),
                                    })
                                  : t("Not used yet")}
                          </small>
                        </span>
                        {task.pinned && <Pin size={15} aria-hidden="true" />}
                      </button>
                      <button
                        className="button secondary"
                        disabled={busy || (!!recent && active(recent))}
                        aria-label={t("Start {name}", { name: task.name })}
                        onClick={() =>
                          void perform(async () => {
                            const run = await api<TaskRun>(
                              `/tasks/${task.id}/run`,
                              {},
                            );
                            await refreshRuns();
                            openTask(task, run.id);
                          })
                        }
                      >
                        {recent && active(recent) ? (
                          <LoaderCircle size={16} className="spin" />
                        ) : (
                          <Play size={16} />
                        )}
                        {t("Start")}
                      </button>
                      <Menu
                        className="icon-button"
                        label={t("Options for {name}", { name: task.name })}
                        items={[
                          {
                            label: task.pinned ? t("Unpin") : t("Pin to top"),
                            icon: <Pin />,
                            onSelect: () => change({ pinned: !task.pinned }),
                          },
                          task.schedule.enabled && {
                            label: t("Stop doing it by itself"),
                            icon: <Pause />,
                            onSelect: () =>
                              change({
                                schedule: { ...task.schedule, enabled: false },
                              }),
                          },
                          {
                            label: t("Delete"),
                            icon: <Trash2 />,
                            danger: true,
                            onSelect: () => setRemove(task),
                          },
                        ]}
                      >
                        <Ellipsis size={18} />
                      </Menu>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {!!runs.length && (
            <section className="task-recents">
              <h2>{t("Results")}</h2>
              {runs.slice(0, 6).map((run) => (
                <button
                  key={run.id}
                  onClick={() => {
                    const task = tasks.find((task) => task.id === run.task_id);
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
        <ConfirmDialog
          title={t("Delete “{name}”?", { name: remove.name })}
          action={t("Delete")}
          onClose={() => setRemove(null)}
          onConfirm={async () => {
            await api(`/tasks/${remove.id}/remove`, {
              confirmation: remove.name,
            });
            setEditing(false);
            setSelectedId(null);
            await refreshRuns();
          }}
        >
          {t("It also stops doing it by itself. Past results stay.")}
        </ConfirmDialog>
      )}
    </main>
  );
}
