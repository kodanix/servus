import { getLocale, t } from "../../shared/i18n";

import { useState } from "react";
import { api, errorMessage } from "../../shared/api/client";
import { Select } from "../../shared/ui/Select";
import {
  defaultGgufConfig,
  type GgufConfig,
} from "../../shared/lib/model-memory";

export function GgufMemoryFields({
  value,
  onChange,
  maxContext = 131072,
}: {
  value: GgufConfig;
  onChange: (value: GgufConfig) => void;
  maxContext?: number;
}) {
  return (
    <div className="gguf-memory-fields">
      <p className="field-hint">
        {t(
          "Chat sizes context automatically. To fix a conversation's capacity, choose Manual in Chat settings → Model & memory. GPU and thread preferences below still apply.",
        )}
      </p>
      <label>
        {t("Context capacity")}
        <Select
          aria-label={t("GGUF context capacity")}
          value={value.context_window}
          onValueChange={(v) =>
            onChange({ ...value, context_window: Number(v) })
          }
        >
          {[1024, 2048, 4096, 8192, 16384, 32768, 65536, 131072]
            .filter((v) => v <= maxContext)
            .map((v) => (
              <option key={v} value={v}>
                {v.toLocaleString(getLocale())}
                {t(" tokens")}
              </option>
            ))}
        </Select>
      </label>
      <label>
        {t("GPU usage")}
        <Select
          aria-label={t("GGUF GPU usage")}
          value={
            value.gpu_layers === -1
              ? "auto"
              : value.gpu_layers === 0
                ? "cpu"
                : "custom"
          }
          onValueChange={(v) =>
            onChange({
              ...value,
              gpu_layers: v === "auto" ? -1 : v === "cpu" ? 0 : 32,
            })
          }
        >
          <option value="auto">{t("Automatically fit GPU memory")}</option>
          <option value="cpu">{t("CPU only")}</option>
          <option value="custom">{t("Choose GPU layers")}</option>
        </Select>
        {value.gpu_layers > 0 && (
          <input
            aria-label={t("GGUF GPU layers")}
            type="number"
            min={1}
            max={1000}
            value={value.gpu_layers}
            onChange={(e) =>
              onChange({ ...value, gpu_layers: Number(e.target.value) })
            }
          />
        )}
        <span className="field-hint">
          {t(
            "Automatic mode keeps a GPU memory reserve. CPU mode is slower but leaves GPU memory free.",
          )}
        </span>
      </label>
      <label>
        {t("CPU threads")}
        <input
          aria-label={t("GGUF CPU threads")}
          type="number"
          min={0}
          max={256}
          value={value.threads}
          onChange={(e) =>
            onChange({ ...value, threads: Number(e.target.value) })
          }
        />
        <span className="field-hint">
          {t("0 lets llama.cpp choose. Longer contexts use more memory.")}
        </span>
      </label>
    </div>
  );
}

export function SavedGgufMemory({
  model,
  onSaved,
}: {
  model: {
    id: string;
    context_window?: number | null;
    runtime_config?: GgufConfig | null;
  };
  onSaved: () => void;
}) {
  const [value, setValue] = useState(model.runtime_config || defaultGgufConfig);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  return (
    <details className="gguf-saved-memory">
      <summary>{t("Memory settings")}</summary>
      <GgufMemoryFields
        value={value}
        onChange={setValue}
        maxContext={model.context_window ?? undefined}
      />
      <button
        className="button secondary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setMessage("");
          try {
            await api(`/text/models/${model.id}/runtime`, value, "PATCH");
            setMessage(
              t(
                "Saved. Applies to the next request; an active reply keeps its current settings.",
              ),
            );
            onSaved();
          } catch (error) {
            setMessage(errorMessage(error));
          } finally {
            setBusy(false);
          }
        }}
      >
        {t("Save memory settings")}
      </button>
      {message && (
        <p className="field-hint" role="status">
          {message}
        </p>
      )}
    </details>
  );
}
