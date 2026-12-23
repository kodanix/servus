import { EmptyState } from "../../shared/ui/EmptyState";
import { PageHeader } from "../../shared/ui/PageHeader";
import { Tabs } from "../../shared/ui/Tabs";
import { projectsApi } from "../projects/api";
import { errorMessage } from "../../shared/api/client";
import { statusLabel } from "../../shared/lib/status";
import { t } from "../../shared/i18n";
import { TrainingSetup } from "./components/TrainingSetup";

import { Check, History, LoaderCircle } from "lucide-react";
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
  /** Pictures are kept in a project. A first one is made for people who have none. */
  async function openImport() {
    try {
      if (!project) {
        await projectsApi.create({
          name: t("My training"),
          parent_folder: null,
          template_id: "custom",
        });
        onChanged();
      }
      setDialog("import");
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }
  return (
    <main className="page training-page">
      <PageHeader
        title={t("Train")}
        description={t(
          "Teach Servus a style, a person or a thing with your own pictures.",
        )}
      />
      <Tabs
        label={t("Training")}
        idPrefix="training"
        value={tab}
        onChange={setTab}
        items={[
          { id: "new", label: t("Teach something") },
          { id: "history", label: t("Results"), count: runs.length },
        ]}
      />
      {error && (
        <div className="error-inline" role="alert">
          {error}
          <button className="text-button" onClick={() => setError("")}>
            {t("Close")}
          </button>
        </div>
      )}
      <div
        className="tab-panel"
        key={tab}
        role="tabpanel"
        id={`training-panel-${tab}`}
        aria-labelledby={`training-tab-${tab}`}
      >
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
            captionsReady={captionsReady}
            canStart={canStart}
            set={set}
            start={start}
            onAddModel={onAddModel}
            onImport={() => void openImport()}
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
                    <span>
                      {trainingActive(item)
                        ? t("{percent}% done", {
                            percent: Math.round(
                              (item.step / item.config.steps) * 100,
                            ),
                          })
                        : statusLabel(item.status)}
                    </span>
                  </div>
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
          <EmptyState
            title={t("Nothing trained yet")}
            text={t(
              "Show Servus some pictures first. What it learned appears here.",
            )}
          >
            <button className="button primary" onClick={() => setTab("new")}>
              {t("Start teaching")}
            </button>
          </EmptyState>
        )}
      </div>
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
