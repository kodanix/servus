import { getLocale, t } from "../../../shared/i18n";

import { Check, Cpu, LoaderCircle, Play } from "lucide-react";

import { FeatureIcon } from "../../../shared/ui/FeatureIcon";

import { datasetImageUrl } from "../types";
import type { TrainPageController } from "../useTrainingController";
type Props = Pick<
  TrainPageController,
  | "form"
  | "capabilities"
  | "busy"
  | "model"
  | "dataset"
  | "project"
  | "captionsReady"
  | "canStart"
  | "start"
>;
export function TrainingSummary({
  form,
  capabilities,
  busy,
  model,
  dataset,
  project,
  captionsReady,
  canStart,
  start,
}: Props) {
  return (
    <>
      <aside className="training-summary">
        <div className="training-summary-title">
          <FeatureIcon name="train" />
          <h2>{t("Your next LoRA")}</h2>
        </div>
        <div className="training-summary-art" aria-hidden="true">
          {dataset ? (
            <div>
              {dataset.items.slice(0, 4).map((item) => (
                <img
                  key={item.id}
                  src={datasetImageUrl(dataset.id, item.id)}
                  alt=""
                />
              ))}
            </div>
          ) : (
            <FeatureIcon name="train" size="large" />
          )}
        </div>
        <h3>{form.name.trim() || t("A new way to create")}</h3>
        <p className="muted">{model?.name || t("Choose a base model")}</p>
        <dl className="training-review">
          <div>
            <dt>{t("Training images")}</dt>
            <dd>{dataset?.items.length || "—"}</dd>
          </div>
          <div>
            <dt>{t("Training steps")}</dt>
            <dd>{form.steps.toLocaleString(getLocale())}</dd>
          </div>
          <div>
            <dt>{t("Resolution")}</dt>
            <dd>
              {form.resolution} × {form.resolution}
            </dd>
          </div>
          <div>
            <dt>{t("Result")}</dt>
            <dd>{t("LoRA · safetensors")}</dd>
          </div>
        </dl>
        <div className="training-checks">
          <span className={project && model ? "done" : ""}>
            <Check size={14} />
            {t("Project and base model")}
          </span>
          <span className={captionsReady ? "done" : ""}>
            <Check size={14} />
            {t("Images with captions")}
          </span>
          <span className={form.name.trim() ? "done" : ""}>
            <Check size={14} />
            {t("A name for your LoRA")}
          </span>
        </div>
        <button
          className="button primary training-start"
          disabled={!canStart}
          onClick={() => void start()}
        >
          {busy ? (
            <LoaderCircle className="spin" size={17} />
          ) : (
            <Play size={16} />
          )}
          {busy ? t("Queuing training…") : t("Start training")}
        </button>
        <p className="field-hint">
          {t(
            "Weights, captions, settings and logs are saved inside this project. Completed LoRAs appear in Models.",
          )}
        </p>
        <div className="training-device">
          <Cpu size={17} />
          <div>
            <strong>
              {capabilities?.device?.replace("NVIDIA GeForce ", "") ||
                t("Checking training engine…")}
            </strong>
            <span>
              {capabilities?.ready
                ? t("{value0} GB · runs on your computer", {
                    value0: capabilities.vram_gb,
                  })
                : capabilities?.reason || t("Preparing local runtime")}
            </span>
          </div>
        </div>
      </aside>
    </>
  );
}
