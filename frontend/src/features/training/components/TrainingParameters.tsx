import { t } from "../../../shared/i18n";
import { SlidersHorizontal } from "lucide-react";
import { Select } from "../../../shared/ui/Select";
import { presets } from "../presets";

import type { TrainPageController } from "../useTrainingController";
type Props = Pick<TrainPageController, "form" | "set">;
export function TrainingParameters({ form, set }: Props) {
  return (
    <>
      <section className="training-step">
        <div className="training-step-title">
          <span>03</span>
          <div>
            <h2>{t("Set the pace")}</h2>
            <p>{t("Start small, test the result, then adjust.")}</p>
          </div>
        </div>
        <div
          className="training-presets"
          role="group"
          aria-label={t("Training presets")}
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
              <span>
                {preset.steps}
                {t(" steps · rank ")}
                {preset.rank}
              </span>
              <small>{preset.detail}</small>
            </button>
          ))}
        </div>
        <details className="training-advanced">
          <summary>
            <SlidersHorizontal size={15} />
            {t("Advanced settings")}
          </summary>
          <div className="training-fields">
            <label>
              {t("Training steps")}
              <input
                type="number"
                min={1}
                max={10000}
                value={form.steps}
                onChange={(event) => set({ steps: Number(event.target.value) })}
                required
              />
            </label>
            <label>
              {t("Resolution")}
              <Select
                value={form.resolution}
                onValueChange={(nextValue) =>
                  set({ resolution: Number(nextValue) })
                }
              >
                <option value={512}>{t("512 px · lower memory")}</option>
                <option value={768}>{t("768 px")}</option>
                <option value={1024}>{t("1024 px · more memory")}</option>
              </Select>
            </label>
            <label>
              {t("LoRA rank")}
              <Select
                value={form.rank}
                onValueChange={(nextValue) => set({ rank: Number(nextValue) })}
              >
                {[4, 8, 16, 32].map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </Select>
            </label>
            <label>
              {t("Learning rate")}
              <input
                type="number"
                min={0.000001}
                max={0.001}
                step="any"
                value={form.learning_rate}
                onChange={(event) =>
                  set({ learning_rate: Number(event.target.value) })
                }
                required
              />
            </label>
            <label>
              {t("Gradient accumulation")}
              <input
                type="number"
                min={1}
                max={8}
                value={form.gradient_accumulation}
                onChange={(event) =>
                  set({
                    gradient_accumulation: Number(event.target.value),
                  })
                }
                required
              />
            </label>
            <label>
              {t("Seed")}
              <input
                type="number"
                min={0}
                max={4294967295}
                value={form.seed}
                onChange={(event) => set({ seed: Number(event.target.value) })}
                required
              />
            </label>
          </div>
          <p className="field-hint">
            {t(
              "Images are resized and center-cropped to a square. Higher resolution and rank use more memory. Each update uses one image per accumulation step.",
            )}
          </p>
        </details>
      </section>
    </>
  );
}
