import { t } from "../../../shared/i18n";
import {
  Box,
  LoaderCircle,
  Plus,
  RectangleHorizontal,
  RectangleVertical,
  SlidersHorizontal,
  Sparkles,
  Square,
} from "lucide-react";
import type { FormEvent } from "react";
import type { Generation, Model } from "../../../shared/api/types";
import { familyLabel } from "../../../shared/api/types";
import { Select } from "../../../shared/ui/Select";

export function Composer({
  value,
  models,
  working,
  ready,
  onChange,
  onGenerate,
  onAddModel,
}: {
  value: Generation;
  models: Model[];
  working: boolean;
  ready: boolean;
  onChange: (value: Generation) => void;
  onGenerate: () => void;
  onAddModel: () => void;
}) {
  const set = (patch: Partial<Generation>) => onChange({ ...value, ...patch });
  const model = models.find((item) => item.id === value.model_id);
  const loras = models.filter(
    (item) =>
      item.kind === "lora" &&
      item.family === model?.family &&
      (!item.base_model_id || item.base_model_id === model?.id),
  );
  const baseModels = models.filter((item) => item.kind === "model");
  function submit(e: FormEvent) {
    e.preventDefault();
    onGenerate();
  }
  return (
    <aside className="composer">
      <form onSubmit={submit}>
        <div className="composer-heading">
          <Sparkles size={17} />
          <h2>{t("Create an image")}</h2>
          <span className="mini-dot" />
        </div>
        <div className="model-picker">
          <div className="label-line">
            <label htmlFor="model">{t("Model")}</label>
            <button type="button" className="text-button" onClick={onAddModel}>
              <Plus size={13} />
              {t("Add")}
            </button>
          </div>
          <div className="select-icon">
            <Box size={17} />
            <Select
              id="model"
              value={value.model_id}
              onValueChange={(nextValue) =>
                set({ model_id: nextValue, lora_id: null })
              }
            >
              <option value="" disabled>
                {t("Choose a model")}
              </option>
              {baseModels.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
          </div>
          {model && (
            <p className="field-hint">
              {familyLabel(model.family)} <span className="dot-divider">·</span>{" "}
              {t("Local model")}
            </p>
          )}
        </div>
        <label className="prompt-label" htmlFor="prompt">
          {t("Your prompt")}
          <span aria-hidden="true">{t("Let’s make it real.")}</span>
        </label>
        <textarea
          id="prompt"
          className="prompt-input"
          value={value.prompt}
          maxLength={8000}
          onChange={(e) => set({ prompt: e.target.value })}
          placeholder={t(
            "A quiet cabin beside a mountain lake, blue hour, a warm light in the window…",
          )}
          onKeyDown={(e) => {
            if (
              (e.ctrlKey || e.metaKey) &&
              e.key === "Enter" &&
              value.prompt.trim() &&
              value.model_id &&
              !working &&
              ready
            ) {
              e.preventDefault();
              onGenerate();
            }
          }}
        />
        <fieldset className="aspect-picker">
          <legend>{t("Shape")}</legend>
          <div className="segments">
            {(
              [
                ["square", Square, "Square"],
                ["landscape", RectangleHorizontal, "Wide"],
                ["portrait", RectangleVertical, "Portrait"],
              ] as const
            ).map(([aspect, Icon, label]) => (
              <button
                type="button"
                key={aspect}
                aria-pressed={value.aspect === aspect}
                className={value.aspect === aspect ? "selected" : ""}
                onClick={() => set({ aspect })}
              >
                <Icon size={18} />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <div className="two-fields">
          <label>
            {t("Quality")}
            <Select
              value={value.quality}
              onValueChange={(nextValue) =>
                set({ quality: nextValue as Generation["quality"] })
              }
            >
              <option value="quick">{t("Quick draft")}</option>
              <option value="balanced">{t("Balanced")}</option>
              <option value="best">{t("Best quality")}</option>
            </Select>
          </label>
          <label>
            {t("Images")}
            <Select
              value={value.count}
              onValueChange={(nextValue) => set({ count: Number(nextValue) })}
            >
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  {n} {n === 1 ? t("image") : t("images")}
                </option>
              ))}
            </Select>
          </label>
        </div>
        <details className="more-options">
          <summary>
            <SlidersHorizontal size={14} />
            {t("More options")}
          </summary>
          <div className="form-stack">
            <label>
              {t("Leave out")}
              <textarea
                rows={2}
                value={value.negative_prompt}
                onChange={(e) => set({ negative_prompt: e.target.value })}
                disabled={model?.family === "flux"}
                placeholder={
                  model?.family === "flux"
                    ? t("Not used by FLUX.1")
                    : t("e.g. blurry, text, watermark")
                }
              />
            </label>
            <label>
              {t("Seed")}
              <input
                type="number"
                min={0}
                max={4294967295}
                value={value.seed ?? ""}
                placeholder={t("Random each time")}
                onChange={(e) =>
                  set({
                    seed: e.target.value === "" ? null : Number(e.target.value),
                  })
                }
              />
            </label>
            <label>
              {t("LoRA add-on")}
              <Select
                value={value.lora_id || ""}
                onValueChange={(nextValue) =>
                  set({ lora_id: nextValue || null })
                }
              >
                <option value="">{t("None")}</option>
                {loras.map((lora) => (
                  <option key={lora.id} value={lora.id}>
                    {lora.name}
                  </option>
                ))}
              </Select>
            </label>
            {value.lora_id && (
              <label>
                {t("LoRA strength")}{" "}
                <span className="muted">{value.lora_strength.toFixed(1)}</span>
                <input
                  type="range"
                  min="0"
                  max="2"
                  step="0.1"
                  value={value.lora_strength}
                  onChange={(e) =>
                    set({ lora_strength: Number(e.target.value) })
                  }
                />
              </label>
            )}
            {loras.length === 0 && (
              <button
                type="button"
                className="text-button"
                onClick={onAddModel}
              >
                <Plus size={13} />
                {t("Import a compatible LoRA")}
              </button>
            )}
          </div>
        </details>
        {baseModels.length === 0 && (
          <p className="helper-note">
            {t("Add your first model to start creating.")}
          </p>
        )}
        {!ready && (
          <p className="error-inline">
            {t("Image engine not installed. Run the setup script first.")}
          </p>
        )}
        <button
          type="submit"
          className="button generate"
          disabled={
            working || !ready || !value.prompt.trim() || !value.model_id
          }
        >
          {working ? (
            <LoaderCircle className="spin" size={18} />
          ) : (
            <Sparkles size={18} />
          )}{" "}
          {working ? t("Creating your image…") : t("Generate image")}
          <span>↵</span>
        </button>
        <p className="save-note">{t("Automatically saved to this project.")}</p>
      </form>
    </aside>
  );
}
