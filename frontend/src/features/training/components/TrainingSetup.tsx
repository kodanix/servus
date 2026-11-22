import { t } from "../../../shared/i18n";
import { Box, Plus } from "lucide-react";
import { Select } from "../../../shared/ui/Select";
import { DatasetStep } from "./DatasetStep";
import { TrainingParameters } from "./TrainingParameters";
import { TrainingSummary } from "./TrainingSummary";

import { familyLabel } from "../../../shared/api/types";

import type { TrainPageController } from "../useTrainingController";
type Props = Pick<
  TrainPageController,
  | "form"
  | "datasets"
  | "capabilities"
  | "setDialog"
  | "busy"
  | "loadingDataset"
  | "activeProjects"
  | "bases"
  | "model"
  | "dataset"
  | "project"
  | "captionsReady"
  | "canStart"
  | "set"
  | "start"
  | "onAddModel"
  | "onNewProject"
>;
export function TrainingSetup({
  form,
  datasets,
  capabilities,
  setDialog,
  busy,
  loadingDataset,
  activeProjects,
  bases,
  model,
  dataset,
  project,
  captionsReady,
  canStart,
  set,
  start,
  onAddModel,
  onNewProject,
}: Props) {
  return (
    <>
      <div className="training-layout">
        <form
          className="training-form"
          onSubmit={(event) => {
            event.preventDefault();
            void start();
          }}
        >
          <section className="training-step">
            <div className="training-step-title">
              <span>01</span>
              <div>
                <h2>{t("Pick a starting point")}</h2>
                <p>
                  {t("Your LoRA will learn from an installed image model.")}
                </p>
              </div>
            </div>
            <div className="training-fields">
              <label>
                {t("Project")}
                <Select
                  value={form.project_id}
                  onValueChange={(nextValue) =>
                    set({ project_id: nextValue, dataset_id: "" })
                  }
                >
                  <option value="" disabled>
                    {t("Choose a project")}
                  </option>
                  {activeProjects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                    </option>
                  ))}
                </Select>
              </label>
              <label>
                {t("Base model")}
                <Select
                  value={form.model_id}
                  onValueChange={(nextValue) => set({ model_id: nextValue })}
                >
                  <option value="" disabled>
                    {t("Choose a base model")}
                  </option>
                  {bases.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.name} · {familyLabel(model.family)}
                    </option>
                  ))}
                </Select>
              </label>
            </div>
            {(!activeProjects.length || !bases.length) && (
              <div className="training-prerequisites">
                {!activeProjects.length && (
                  <button
                    className="button secondary"
                    type="button"
                    onClick={onNewProject}
                  >
                    <Plus size={15} />
                    {t("Create project")}
                  </button>
                )}
                {!bases.length && (
                  <button
                    className="button secondary"
                    type="button"
                    onClick={onAddModel}
                  >
                    <Box size={15} />
                    {t("Add SD or SDXL model")}
                  </button>
                )}
              </div>
            )}
            <label>
              {t("LoRA name")}
              <input
                value={form.name}
                maxLength={80}
                placeholder={t("e.g. Amber illustrations")}
                onChange={(event) => set({ name: event.target.value })}
                required
              />
            </label>
            <p className="field-hint">
              {t(
                "LoRA learns a small set of extra weights. Your base model stays unchanged. SD 1.x and SDXL are supported; FLUX training is not available yet.",
              )}
            </p>
          </section>
          <DatasetStep
            form={form}
            datasets={datasets}
            setDialog={setDialog}
            loadingDataset={loadingDataset}
            dataset={dataset}
            project={project}
            captionsReady={captionsReady}
            set={set}
          />
          <TrainingParameters form={form} set={set} />
        </form>
        <TrainingSummary
          form={form}
          capabilities={capabilities}
          busy={busy}
          model={model}
          dataset={dataset}
          project={project}
          captionsReady={captionsReady}
          canStart={canStart}
          start={start}
        />
      </div>
    </>
  );
}
