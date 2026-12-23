import {
  LoaderCircle,
  Plus,
  RectangleHorizontal,
  RectangleVertical,
  SlidersHorizontal,
  Sparkles,
  Square,
} from "lucide-react";
import type { Generation, Model } from "../../../shared/api/types";
import { t } from "../../../shared/i18n";
import { Select } from "../../../shared/ui/Select";

/** Words first, then shape and amount. Everything else waits under "More options". */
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
  const styles = models.filter(
    (item) =>
      item.kind === "lora" &&
      item.family === model?.family &&
      (!item.base_model_id || item.base_model_id === model?.id),
  );
  const baseModels = models.filter((item) => item.kind === "model");
  const possible = !working && ready && !!value.prompt.trim() && !!model;
  const shapes = [
    ["square", Square, t("Square")],
    ["landscape", RectangleHorizontal, t("Wide")],
    ["portrait", RectangleVertical, t("Tall")],
  ] as const;
  return (
    <form
      className="composer"
      aria-label={t("Make a picture")}
      onSubmit={(event) => {
        event.preventDefault();
        onGenerate();
      }}
    >
      <label htmlFor="prompt">{t("What should the picture show?")}</label>
      <textarea
        id="prompt"
        className="prompt-input"
        value={value.prompt}
        maxLength={8000}
        onChange={(event) => set({ prompt: event.target.value })}
        placeholder={t("A cabin by a mountain lake, warm light in the window")}
        onKeyDown={(event) => {
          if (
            (event.ctrlKey || event.metaKey) &&
            event.key === "Enter" &&
            possible
          ) {
            event.preventDefault();
            onGenerate();
          }
        }}
      />
      <fieldset className="aspect-picker">
        <legend>{t("Shape")}</legend>
        <div className="segments">
          {shapes.map(([aspect, Icon, label]) => (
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
      <fieldset className="aspect-picker">
        <legend>{t("How many?")}</legend>
        <div className="segments">
          {[1, 2, 3, 4].map((count) => (
            <button
              type="button"
              key={count}
              aria-pressed={value.count === count}
              className={value.count === count ? "selected" : ""}
              onClick={() => set({ count })}
            >
              {count}
            </button>
          ))}
        </div>
      </fieldset>
      <label>
        {t("Quality")}
        <Select
          value={value.quality}
          onValueChange={(next) =>
            set({ quality: next as Generation["quality"] })
          }
        >
          <option value="quick">{t("Quick draft")}</option>
          <option value="balanced">{t("Balanced")}</option>
          <option value="best">{t("Best quality")}</option>
        </Select>
      </label>
      {!!baseModels.length && (
        <div className="model-picker">
          <div className="label-line">
            <label htmlFor="model">{t("Model")}</label>
            <button type="button" className="text-button" onClick={onAddModel}>
              <Plus size={14} />
              {t("Add")}
            </button>
          </div>
          <Select
            id="model"
            value={value.model_id}
            onValueChange={(next) => set({ model_id: next, lora_id: null })}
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
      )}
      {!!styles.length && (
        <label>
          {t("Style add-on")}
          <Select
            value={value.lora_id || ""}
            onValueChange={(next) => set({ lora_id: next || null })}
          >
            <option value="">{t("None")}</option>
            {styles.map((style) => (
              <option key={style.id} value={style.id}>
                {style.name}
              </option>
            ))}
          </Select>
        </label>
      )}
      {value.lora_id && (
        <label>
          {t("Style strength")}{" "}
          <span className="muted">{value.lora_strength.toFixed(1)}</span>
          <input
            type="range"
            min="0"
            max="2"
            step="0.1"
            value={value.lora_strength}
            onChange={(event) =>
              set({ lora_strength: Number(event.target.value) })
            }
          />
        </label>
      )}
      <details className="more-options">
        <summary>
          <SlidersHorizontal size={15} />
          {t("More options")}
        </summary>
        <div className="form-stack">
          <label>
            {t("Leave out")}
            <textarea
              rows={2}
              value={value.negative_prompt}
              onChange={(event) => set({ negative_prompt: event.target.value })}
              disabled={model?.family === "flux"}
              placeholder={
                model?.family === "flux"
                  ? t("Not used by FLUX.1")
                  : t("e.g. blurry, text, watermark")
              }
            />
          </label>
          <label>
            {t("Repeat number (seed)")}
            <input
              type="number"
              min={0}
              max={4294967295}
              value={value.seed ?? ""}
              placeholder={t("Random each time")}
              onChange={(event) =>
                set({
                  seed:
                    event.target.value === ""
                      ? null
                      : Number(event.target.value),
                })
              }
            />
          </label>
        </div>
      </details>
      {!ready && (
        <p className="error-inline" role="alert">
          {t("Pictures cannot be made yet: the picture engine is missing.")}
        </p>
      )}
      <button
        type="submit"
        className="button primary generate"
        disabled={!possible}
      >
        {working ? (
          <LoaderCircle className="spin" size={18} />
        ) : (
          <Sparkles size={18} />
        )}
        {working ? t("Making your picture…") : t("Make picture")}
      </button>
    </form>
  );
}
