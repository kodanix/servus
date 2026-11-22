import { serverText } from "../../../shared/i18n/messages";
import { t } from "../../../shared/i18n";
import {
  ArrowRight,
  Check,
  Images,
  LoaderCircle,
  Pencil,
  Plus,
} from "lucide-react";
import { Select } from "../../../shared/ui/Select";

import { datasetImageUrl } from "../types";
import type { TrainPageController } from "../useTrainingController";
type Props = Pick<
  TrainPageController,
  | "form"
  | "datasets"
  | "setDialog"
  | "loadingDataset"
  | "dataset"
  | "project"
  | "captionsReady"
  | "set"
>;
export function DatasetStep({
  form,
  datasets,
  setDialog,
  loadingDataset,
  dataset,
  project,
  captionsReady,
  set,
}: Props) {
  return (
    <>
      <section className="training-step">
        <div className="training-step-title">
          <span>02</span>
          <div>
            <h2>{t("Give it examples")}</h2>
            <p>
              {t("A focused dataset and clear captions make the difference.")}
            </p>
          </div>
        </div>
        {!!datasets.length && (
          <label>
            {t("Dataset")}
            <Select
              value={form.dataset_id}
              onValueChange={(nextValue) => set({ dataset_id: nextValue })}
            >
              {datasets.map((dataset) => (
                <option key={dataset.id} value={dataset.id}>
                  {dataset.name} · {dataset.items.length}
                  {t(" images")}
                </option>
              ))}
            </Select>
          </label>
        )}
        {loadingDataset ? (
          <p className="muted">
            <LoaderCircle className="spin" size={15} />
            {t(" Loading datasets…")}
          </p>
        ) : dataset ? (
          <>
            <div className="dataset-strip">
              {dataset.items.slice(0, 6).map((item) => (
                <img
                  key={item.id}
                  src={datasetImageUrl(dataset.id, item.id)}
                  alt={item.original_name}
                />
              ))}
            </div>
            <div className="dataset-summary">
              <span
                className={captionsReady ? "ready-label" : "caption-needed"}
              >
                {captionsReady ? <Check size={14} /> : <Pencil size={14} />}
                {dataset.items.filter((item) => item.caption.trim()).length}/
                {dataset.items.length}
                {t(" captioned")}
              </span>
              <button
                className="text-button"
                type="button"
                onClick={() => setDialog("captions")}
              >
                <Pencil size={14} />
                {t("Review captions")}
              </button>
            </div>
            {!!dataset.rejected.length && (
              <details className="dataset-rejected">
                <summary>
                  {dataset.rejected.length}
                  {t(" files could not be imported")}
                </summary>
                {dataset.rejected.map((item) => (
                  <p key={item.name}>
                    {item.name}: {serverText(item.reason)}
                  </p>
                ))}
              </details>
            )}
            <button
              className="text-button"
              type="button"
              disabled={!project}
              onClick={() => setDialog("import")}
            >
              <Plus size={14} />
              {t("Add another dataset")}
            </button>
          </>
        ) : (
          <button
            className="dataset-empty"
            type="button"
            disabled={!project}
            onClick={() => setDialog("import")}
          >
            <Images size={30} strokeWidth={1.4} />
            <strong>{t("Add an image folder")}</strong>
            <span>{t("Bring images and optional .txt captions")}</span>
            <span className="dataset-empty-action">
              {t("Choose folder ")}
              <ArrowRight size={14} />
            </span>
          </button>
        )}
      </section>
    </>
  );
}
