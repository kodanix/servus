import { serverText } from "../../../shared/i18n/messages";
import { t } from "../../../shared/i18n";
import { Check, Images, LoaderCircle, Pencil, Plus } from "lucide-react";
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
  | "captionsReady"
  | "set"
> & { onImport: () => void };
export function DatasetStep({
  form,
  datasets,
  setDialog,
  loadingDataset,
  dataset,
  captionsReady,
  set,
  onImport,
}: Props) {
  return (
    <>
      <section className="training-step">
        <h2>{t("1. Show it pictures")}</h2>
        <p className="muted">
          {t("10 to 30 clear pictures of the same thing or style work best.")}
        </p>
        {datasets.length > 1 && (
          <label>
            {t("Picture set")}
            <Select
              value={form.dataset_id}
              onValueChange={(nextValue) => set({ dataset_id: nextValue })}
            >
              {datasets.map((dataset) => (
                <option key={dataset.id} value={dataset.id}>
                  {t("{name} ({count} pictures)", {
                    name: dataset.name,
                    count: dataset.items.length,
                  })}
                </option>
              ))}
            </Select>
          </label>
        )}
        {loadingDataset ? (
          <p className="muted">
            <LoaderCircle className="spin" size={15} />
            {t("Loading your pictures…")}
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
                {captionsReady
                  ? t("All pictures have a description")
                  : t("{count} pictures need a description", {
                      count: dataset.items.filter(
                        (item) => !item.caption.trim(),
                      ).length,
                    })}
              </span>
              <button
                className="text-button"
                type="button"
                onClick={() => setDialog("captions")}
              >
                <Pencil size={14} />
                {t("Describe the pictures")}
              </button>
            </div>
            {!!dataset.rejected.length && (
              <details className="dataset-rejected">
                <summary>
                  {t("{count} files could not be used", {
                    count: dataset.rejected.length,
                  })}
                </summary>
                {dataset.rejected.map((item) => (
                  <p key={item.name}>
                    {item.name}: {serverText(item.reason)}
                  </p>
                ))}
              </details>
            )}
            <button className="text-button" type="button" onClick={onImport}>
              <Plus size={14} />
              {t("Add other pictures")}
            </button>
          </>
        ) : (
          <button className="dataset-empty" type="button" onClick={onImport}>
            <Images size={30} strokeWidth={1.4} />
            <strong>{t("Choose a folder with pictures")}</strong>
          </button>
        )}
      </section>
    </>
  );
}
