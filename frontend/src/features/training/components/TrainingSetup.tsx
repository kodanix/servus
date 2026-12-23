import { Box, LoaderCircle, Play, SlidersHorizontal } from "lucide-react";
import { t } from "../../../shared/i18n";
import { serverText } from "../../../shared/i18n/messages";
import { Select } from "../../../shared/ui/Select";
import { familyLabel } from "../../../shared/api/types";
import { presets } from "../presets";
import type { TrainPageController } from "../useTrainingController";
import { DatasetStep } from "./DatasetStep";
import { TrainingParameters } from "./TrainingParameters";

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
  | "captionsReady"
  | "canStart"
  | "set"
  | "start"
  | "onAddModel"
> & { onImport: () => void };

/** Three questions from top to bottom, then one button. */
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
  captionsReady,
  canStart,
  set,
  start,
  onAddModel,
  onImport,
}: Props) {
  const missing = !dataset
    ? t("Add some pictures first.")
    : !captionsReady
      ? t("Say what each picture shows.")
      : !form.name.trim()
        ? t("Give it a name.")
        : !model
          ? t("Choose a picture model.")
          : "";
  return (
    <form
      className="training-form"
      onSubmit={(event) => {
        event.preventDefault();
        void start();
      }}
    >
      {capabilities && !capabilities.ready && (
        <p className="training-note" role="status">
          {serverText(capabilities.reason || "") ||
            t("Training is not possible on this computer.")}
        </p>
      )}
      {!bases.length && (
        <div className="training-note">
          <p>{t("Training starts from a picture model. Add one first.")}</p>
          <button className="button primary" type="button" onClick={onAddModel}>
            <Box size={16} />
            {t("Add a picture model")}
          </button>
        </div>
      )}
      <DatasetStep
        form={form}
        datasets={datasets}
        setDialog={setDialog}
        loadingDataset={loadingDataset}
        dataset={dataset}
        captionsReady={captionsReady}
        set={set}
        onImport={onImport}
      />
      <section className="training-step">
        <h2>{t("2. Give it a name")}</h2>
        <input
          aria-label={t("Name of what it learns")}
          value={form.name}
          maxLength={80}
          placeholder={t("For example: My cat Milo")}
          onChange={(event) => set({ name: event.target.value })}
          required
        />
      </section>
      <section className="training-step">
        <h2>{t("3. How long should it practise?")}</h2>
        <div
          className="training-presets"
          role="group"
          aria-label={t("How long should it practise?")}
        >
          {presets.map((preset) => (
            <button
              key={preset.name}
              type="button"
              aria-pressed={
                form.steps === preset.steps && form.rank === preset.rank
              }
              onClick={() => set({ steps: preset.steps, rank: preset.rank })}
            >
              <strong>{preset.name}</strong>
              <small>{preset.detail}</small>
            </button>
          ))}
        </div>
      </section>
      <details className="training-advanced">
        <summary>
          <SlidersHorizontal size={16} />
          {t("More options")}
        </summary>
        <div className="training-fields">
          <label>
            {t("Learn on top of")}
            <Select
              value={form.model_id}
              onValueChange={(nextValue) => set({ model_id: nextValue })}
            >
              <option value="" disabled>
                {t("Choose a model")}
              </option>
              {bases.map((base) => (
                <option key={base.id} value={base.id}>
                  {base.name} ({familyLabel(base.family)})
                </option>
              ))}
            </Select>
          </label>
          {activeProjects.length > 0 && (
            <label>
              {t("Save results in")}
              <Select
                value={form.project_id}
                onValueChange={(nextValue) =>
                  set({ project_id: nextValue, dataset_id: "" })
                }
              >
                {activeProjects.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </Select>
            </label>
          )}
        </div>
        <TrainingParameters form={form} set={set} />
      </details>
      <div className="training-go">
        <button className="button primary" disabled={!canStart}>
          {busy ? (
            <LoaderCircle className="spin" size={17} />
          ) : (
            <Play size={16} />
          )}
          {t("Start teaching")}
        </button>
        {missing && <span className="muted">{missing}</span>}
      </div>
    </form>
  );
}
