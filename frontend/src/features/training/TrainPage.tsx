import { statusLabel } from "../../shared/lib/status";
import { t } from "../../shared/i18n";
import { TrainingSetup } from "./components/TrainingSetup";

import {
  ArrowRight,
  Check,
  GraduationCap,
  History,
  LoaderCircle,
  Plus,
} from "lucide-react";
import type { Model, Project } from "../../shared/api/types";

import { EditCaptions, ImportDataset } from "./DatasetDialogs";
import { RunDetails } from "./RunDetails";
import "./training.css";
import type { TrainingRun } from "./types";
import { trainingActive } from "./types";
import { useTrainingController } from "./useTrainingController";

export function TrainPage({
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
  const {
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
  } = useTrainingController({
    projects,
    models,
    projectId,
    onAddModel,
    onNewProject,
    onChanged,
    onUse,
  });
  return (
    <main className="page training-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t("A LITTLE MORE YOURS")}</p>
          <h1>{t("Train your models")}</h1>
          <p className="muted">
            {t(
              "Teach a style or subject. Keep the result in your own library.",
            )}
          </p>
        </div>
        <span className="training-method">
          <GraduationCap size={18} />
          {t("LoRA fine-tuning")}
        </span>
      </div>
      <div className="training-tabs view-tabs">
        <button aria-pressed={tab === "new"} onClick={() => setTab("new")}>
          <Plus size={15} />
          {t("New run")}
        </button>
        <button
          aria-pressed={tab === "history"}
          onClick={() => setTab("history")}
        >
          <History size={15} />
          {t("Run history")}
          <span>{runs.length}</span>
        </button>
      </div>
      {error && (
        <div className="error-inline" role="alert">
          {error}
          <button className="text-button" onClick={() => setError("")}>
            {t("Dismiss")}
          </button>
        </div>
      )}
      {tab === "new" ? (
        <TrainingSetup
          form={form}
          datasets={datasets}
          capabilities={capabilities}
          setDialog={setDialog}
          busy={busy}
          loadingDataset={loadingDataset}
          activeProjects={activeProjects}
          bases={bases}
          model={model}
          dataset={dataset}
          project={project}
          captionsReady={captionsReady}
          canStart={canStart}
          set={set}
          start={start}
          onAddModel={onAddModel}
          onNewProject={onNewProject}
        />
      ) : runs.length ? (
        <div className="training-history">
          <div className="run-list" aria-label={t("Training runs")}>
            {runs.map((item) => (
              <button
                key={item.id}
                aria-pressed={run?.id === item.id}
                onClick={() => setSelectedRun(item.id)}
              >
                <span className={`run-indicator ${item.status}`}>
                  {trainingActive(item) ? (
                    <LoaderCircle className="spin" size={17} />
                  ) : item.status === "completed" ? (
                    <Check size={17} />
                  ) : (
                    <History size={17} />
                  )}
                </span>
                <div>
                  <strong>{item.name}</strong>
                  <p>{item.model_name}</p>
                  <span>
                    {item.step}/{item.config.steps}
                    {t(" steps · ")}
                    {statusLabel(item.status)}
                  </span>
                </div>
                <ArrowRight size={14} />
              </button>
            ))}
          </div>
          {run && (
            <RunDetails
              key={run.id}
              run={run}
              onUse={onUse}
              onRepeat={(run) => {
                setForm({
                  ...run.config,
                  name: `${run.name.slice(0, 70)} copy`,
                });
                setTab("new");
              }}
              onUpdate={() => {
                void refresh();
                onChanged();
              }}
            />
          )}
        </div>
      ) : (
        <div className="training-history-empty">
          <History size={38} strokeWidth={1.3} />
          <h2>{t("Your learning journey starts here.")}</h2>
          <p>
            {t(
              "Training progress, loss curves and saved LoRAs will appear here.",
            )}
          </p>
          <button className="button primary" onClick={() => setTab("new")}>
            <Plus size={16} />
            {t("Set up a training run")}
          </button>
        </div>
      )}
      {dialog === "import" && project && (
        <ImportDataset
          projectId={project.id}
          onClose={() => setDialog(null)}
          onSaved={datasetSaved}
        />
      )}
      {dialog === "captions" && dataset && (
        <EditCaptions
          dataset={dataset}
          onClose={() => setDialog(null)}
          onSaved={datasetSaved}
        />
      )}
    </main>
  );
}
