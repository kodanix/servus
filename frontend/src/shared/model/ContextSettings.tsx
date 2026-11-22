import { serverText } from "../i18n/messages";
import { getLocale, t } from "../i18n";

import { useEffect, useState } from "react";
import { api, errorMessage } from "../api/client";
import { Select } from "../ui/Select";
import "./context.css";

export type ContextValues = {
  context_mode: "auto" | "manual";
  context_preference: "balanced" | "speed";
  context_target: number;
  context_window: number;
  context_limit: number | null;
  auto_compact: boolean;
  memory_reserve_mb: number;
};
export function contextDefaults(
  value: Partial<ContextValues> = {},
): ContextValues {
  return {
    context_mode: "auto",
    context_preference: "balanced",
    context_target: 65536,
    context_window: 4096,
    context_limit: null,
    auto_compact: true,
    memory_reserve_mb: 1024,
    ...value,
  };
}
type Plan = {
  context_window: number;
  model_limit: number;
  method: string;
  status: string;
  gpu_layers?: number;
  total_layers?: number;
  placement_note?: string;
};

export function ContextSettings({
  modelId,
  value,
  onChange,
  showCompaction = true,
}: {
  modelId: string;
  value: ContextValues;
  onChange: (next: ContextValues) => void;
  showCompaction?: boolean;
}) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!modelId) {
      setPlan(null);
      setError(t("Choose a model to estimate its context."));
      return;
    }
    const controller = new AbortController();
    setPlan(null);
    setError("");
    const timer = setTimeout(() => {
      void api<Plan>(
        "/text/context/preview",
        { model_id: modelId, ...value },
        "POST",
        controller.signal,
      )
        .then(setPlan)
        .catch((e) => {
          if (!controller.signal.aborted) setError(errorMessage(e));
        });
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    modelId,
    value.context_mode,
    value.context_preference,
    value.context_target,
    value.context_window,
    value.context_limit,
    value.memory_reserve_mb,
    revision,
  ]);
  return (
    <div className="chat-context-settings">
      <label>
        {t("Context sizing")}
        <Select
          aria-label={t("Context sizing")}
          value={value.context_mode}
          onValueChange={(mode) =>
            onChange({ ...value, context_mode: mode as "auto" | "manual" })
          }
        >
          <option value="auto">
            {t("Automatic · fit this model to available memory")}
          </option>
          <option value="manual">
            {t("Manual · choose context capacity")}
          </option>
        </Select>
      </label>
      {value.context_mode === "auto" && (
        <label>
          {t("Automatic priority")}
          <Select
            aria-label={t("Automatic priority")}
            value={value.context_preference}
            onValueChange={(preference) =>
              onChange({
                ...value,
                context_preference: preference as "balanced" | "speed",
              })
            }
          >
            <option value="balanced">
              {t("Longer conversations · balanced placement")}
            </option>
            <option value="speed">
              {t("Faster replies · prefer GPU layers")}
            </option>
          </Select>
          <span className="field-hint">
            {t(
              "For GGUF with automatic GPU layers, balanced mode can move layers to system RAM to reach your preferred context. This may slow replies.",
            )}
          </span>
        </label>
      )}
      {value.context_mode === "manual" && (
        <label>
          {t("Context capacity (tokens)")}
          <input
            aria-label={t("Manual context capacity")}
            type="number"
            min={1024}
            max={plan?.model_limit || 2000000}
            step={256}
            value={value.context_window}
            onChange={(e) =>
              onChange({ ...value, context_window: Number(e.target.value) })
            }
          />
        </label>
      )}
      {plan ? (
        <p className="field-hint" role="status">
          {plan.status === "estimated"
            ? t("Estimated fit")
            : plan.status === "loaded"
              ? t("Currently allocated")
              : t("Context")}
          :{" "}
          <strong>
            {plan.context_window.toLocaleString(getLocale())}
            {t(" tokens")}
          </strong>
          {" · "}
          {t("Model limit: ")}
          {plan.model_limit.toLocaleString(getLocale())}.
          {plan.status === "estimated" &&
            t(
              " Rechecked when the model loads; other apps can change available memory.",
            )}
        </p>
      ) : error ? (
        <p className="field-hint" role="status">
          {error}
        </p>
      ) : (
        <p className="field-hint" role="status">
          {t("Calculating memory fit…")}
        </p>
      )}
      {plan?.placement_note && (
        <p className="field-hint">
          {plan.gpu_layers != null &&
            plan.total_layers != null &&
            t("{value0} / {value1} layers on GPU. ", {
              value0: plan.gpu_layers,
              value1: plan.total_layers,
            })}
          {serverText(plan.placement_note || "")}
        </p>
      )}
      {showCompaction && (
        <>
          <label className="context-compaction-toggle">
            <input
              type="checkbox"
              checked={value.auto_compact}
              onChange={(e) =>
                onChange({ ...value, auto_compact: e.target.checked })
              }
            />
            {t("Automatically compact this chat")}
          </label>
          <p className="field-hint">
            {value.auto_compact
              ? t(
                  "Older history and large tool results may be shortened for the model. Full messages stay saved; this is not a lossless summary.",
                )
              : t(
                  "Keep all selected context. If it does not fit, stop with an explanation instead of silently shortening it.",
                )}
          </p>
        </>
      )}
      <details>
        <summary>{t("Context limits & memory reserve")}</summary>
        <button
          type="button"
          className="button secondary"
          onClick={() => setRevision((n) => n + 1)}
        >
          {t("Recheck memory")}
        </button>
        {value.context_mode === "auto" &&
          value.context_preference === "balanced" && (
            <label>
              {t("Preferred GGUF context (tokens)")}
              <input
                aria-label={t("Preferred context")}
                type="number"
                min={1024}
                max={2000000}
                step={256}
                value={value.context_target}
                onChange={(e) =>
                  onChange({ ...value, context_target: Number(e.target.value) })
                }
              />
              <span className="field-hint">
                {t(
                  "A goal, not a guarantee. Default: 65,536. Your model limit, optional ceiling, free memory and explicit GPU-layer settings still take precedence.",
                )}
              </span>
            </label>
          )}
        <label>
          {t("Automatic context ceiling (optional)")}
          <input
            aria-label={t("Automatic context ceiling")}
            type="number"
            min={1024}
            max={plan?.model_limit || 2000000}
            value={value.context_limit ?? ""}
            placeholder={t("Use the model's limit")}
            onChange={(e) =>
              onChange({
                ...value,
                context_limit: e.target.value ? Number(e.target.value) : null,
              })
            }
          />
        </label>
        <label>
          {t("Minimum free memory reserve (MiB per device)")}
          <input
            aria-label={t("Memory reserve")}
            type="number"
            min={256}
            max={65536}
            step={256}
            value={value.memory_reserve_mb}
            onChange={(e) =>
              onChange({ ...value, memory_reserve_mb: Number(e.target.value) })
            }
          />
        </label>
        <p className="field-hint">
          {t(
            "Automatic mode leaves the larger of this reserve or 10% of each device's memory. GGUF uses the runtime's memory planner; Transformers uses tensor shapes and a conservative dense-attention estimate. Manual capacity never exceeds the model's declared limit.",
          )}
        </p>
      </details>
    </div>
  );
}
