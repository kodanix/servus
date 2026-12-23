import { t } from "../../../shared/i18n";
import { Select } from "../../../shared/ui/Select";
import type { TrainPageController } from "../useTrainingController";

type Props = Pick<TrainPageController, "form" | "set">;

/** Exact training values, for people who know what they do. */
export function TrainingParameters({ form, set }: Props) {
  return (
    <>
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
            <option value={512}>{t("512 px, needs the least memory")}</option>
            <option value={768}>{t("768 px")}</option>
            <option value={1024}>{t("1024 px, needs the most memory")}</option>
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
    </>
  );
}
