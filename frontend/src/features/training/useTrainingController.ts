import { useCallback, useEffect, useState } from "react";

import type { Model, Project } from "../../shared/api/types";

import { api, errorMessage } from "../../shared/api/client";

import type {
  Dataset,
  TrainingCapabilities,
  TrainingConfig,
  TrainingRun,
} from "./types";
import { defaultTraining } from "./types";
export function useTrainingController({
  projects,
  models,
  projectId,
  onAddModel,
  onNewProject,
  onChanged,
  onUse,
}: {
  projects: Project[];
  models: Model[];
  projectId: string | null;
  onAddModel: () => void;
  onNewProject: () => void;
  onChanged: () => void;
  onUse: (run: TrainingRun) => void;
}) {
  const [form, setForm] = useState<TrainingConfig>(() => {
    try {
      return {
        ...defaultTraining,
        ...JSON.parse(localStorage.getItem("servus.training.draft") || "{}"),
      };
    } catch {
      return defaultTraining;
    }
  });
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [runs, setRuns] = useState<TrainingRun[]>([]);
  const [capabilities, setCapabilities] = useState<TrainingCapabilities | null>(
    null,
  );
  const [tab, setTab] = useState<"new" | "history">(() =>
    localStorage.getItem("servus.open.training") ? "history" : "new",
  );
  const [selectedRun, setSelectedRun] = useState(
    () => localStorage.getItem("servus.open.training") || "",
  );
  useEffect(() => {
    localStorage.removeItem("servus.open.training");
  }, []);
  const [dialog, setDialog] = useState<"import" | "captions" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadingDataset, setLoadingDataset] = useState(false);
  const activeProjects = projects.filter((project) => !project.archived);
  const bases = models.filter(
    (model) => model.kind === "model" && ["sd", "sdxl"].includes(model.family),
  );
  const model = bases.find((model) => model.id === form.model_id);
  const dataset = datasets.find((dataset) => dataset.id === form.dataset_id);
  const project = activeProjects.find(
    (project) => project.id === form.project_id,
  );
  const captionsReady =
    !!dataset?.items.length &&
    dataset.items.every((item) => item.caption.trim());
  const canStart = !!(
    project &&
    model &&
    captionsReady &&
    form.name.trim() &&
    capabilities?.ready &&
    !busy &&
    !loadingDataset
  );
  const run = runs.find((run) => run.id === selectedRun) || runs[0];
  const set = (patch: Partial<TrainingConfig>) =>
    setForm((value) => ({ ...value, ...patch }));
  useEffect(() => {
    if (!activeProjects.some((project) => project.id === form.project_id)) {
      setForm((value) => ({
        ...value,
        project_id:
          activeProjects.find((project) => project.id === projectId)?.id ||
          activeProjects[0]?.id ||
          "",
        dataset_id: "",
      }));
    }
    if (!bases.some((model) => model.id === form.model_id))
      setForm((value) => ({ ...value, model_id: bases[0]?.id || "" }));
  }, [projects, models, projectId, form.project_id, form.model_id]);
  useEffect(() => {
    localStorage.setItem("servus.training.draft", JSON.stringify(form));
  }, [form]);
  useEffect(() => {
    const abort = new AbortController();
    setDatasets([]);
    setLoadingDataset(true);
    if (!form.project_id) {
      setLoadingDataset(false);
      return;
    }
    api<Dataset[]>(
      `/training/datasets?project_id=${form.project_id}`,
      undefined,
      undefined,
      abort.signal,
    )
      .then((values) => {
        setDatasets(values);
        setForm((form) => ({
          ...form,
          dataset_id: values.some((dataset) => dataset.id === form.dataset_id)
            ? form.dataset_id
            : values[0]?.id || "",
        }));
      })
      .catch((error) => {
        if (!abort.signal.aborted) setError(errorMessage(error));
      })
      .finally(() => {
        if (!abort.signal.aborted) setLoadingDataset(false);
      });
    return () => abort.abort();
  }, [form.project_id]);
  const refresh = useCallback(async () => {
    try {
      setRuns(await api<TrainingRun[]>("/training/runs"));
    } catch (error) {
      setError(errorMessage(error));
    }
  }, []);
  useEffect(() => {
    void api<TrainingCapabilities>("/training/capabilities")
      .then(setCapabilities)
      .catch((error) => setError(errorMessage(error)));
    void refresh();
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 1800);
    return () => window.clearInterval(timer);
  }, [refresh]);
  async function start() {
    if (!canStart) return;
    setBusy(true);
    setError("");
    try {
      const created = await api<TrainingRun>("/training/runs", form);
      setRuns((values) => [created, ...values]);
      setSelectedRun(created.id);
      setTab("history");
      onChanged();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  function datasetSaved(saved: Dataset) {
    setDatasets((values) => [
      saved,
      ...values.filter((dataset) => dataset.id !== saved.id),
    ]);
    set({ dataset_id: saved.id });
    setDialog(null);
  }
  return {
    form,
    setForm,
    datasets,
    runs,
    capabilities,
    tab,
    setTab,
    setSelectedRun,
    dialog,
    setDialog,
    busy,
    error,
    setError,
    loadingDataset,
    activeProjects,
    bases,
    model,
    dataset,
    project,
    captionsReady,
    canStart,
    run,
    set,
    refresh,
    start,
    datasetSaved,
    projectId,
    onAddModel,
    onNewProject,
    onChanged,
    onUse,
  };
}
export type TrainPageController = ReturnType<typeof useTrainingController>;
