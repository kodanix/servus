import { t } from "../../shared/i18n";
import { Cpu, Power, RotateCcw, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { api, errorMessage } from "../../shared/api/client";
import type { RuntimeResponse } from "../../shared/api/generated";
import { runtimeResource, useRuntime } from "../../shared/api/resources";
import { formatBytes } from "../../shared/lib/format";
import { Select } from "../../shared/ui/Select";
import "./operations.css";

export function RuntimePanel({ compact = false }: { compact?: boolean }) {
  const { data: runtime, error: refreshError } = useRuntime();
  const focus = runtime?.chat_focus;
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function act(path: string, body = {}, method = "POST") {
    setBusy(true);
    setError("");
    try {
      runtimeResource.cancelPending();
      runtimeResource.replace(await api<RuntimeResponse>(path, body, method));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className={`runtime-panel ${compact ? "compact" : ""}`}
      aria-label={t("Model memory")}
    >
      {focus?.phase === "loading" || focus?.phase === "waiting" ? (
        <span role="status" aria-label={t("Loading selected model")}>
          <LoaderCircle
            size={compact ? 15 : 22}
            className="spin"
            aria-hidden="true"
          />
        </span>
      ) : (
        <Cpu size={compact ? 15 : 22} />
      )}
      <div className="runtime-title">
        <strong>
          {runtime?.model_name ||
            (runtime?.busy ? t("Loading model…") : t("No model loaded"))}
        </strong>
        <span>
          {runtime?.busy
            ? t("Working")
            : runtime?.alive
              ? t("Ready")
              : t("Worker stopped")}
          {runtime?.alive &&
            t(" · RAM {value0} · GPU {value1}", {
              value0: formatBytes(runtime.rss_bytes, "?"),
              value1: formatBytes(runtime.gpu_allocated_bytes, "?"),
            })}
        </span>
      </div>
      {focus && !["loading", "waiting"].includes(focus.phase) && (
        <p className="field-hint" aria-live="polite">
          {focus.phase === "ready"
            ? t("Active chat: {value0}. Other chats stay saved.", {
                value0: focus.chat_title,
              })
            : focus.phase === "error"
              ? t("Could not prepare the model for {value0}.", {
                  value0: focus.chat_title,
                })
              : t("Last active chat: {value0}. Its model is unloaded.", {
                  value0: focus.chat_title,
                })}
        </p>
      )}
      <button
        className="button secondary"
        disabled={busy || !runtime?.alive || runtime.busy}
        title={t("Release the model and its worker memory")}
        onClick={() => void act("/runtime/unload")}
      >
        <Power size={14} />
        {t("Unload now")}
      </button>
      {!compact && (
        <>
          <label>
            {t("When idle")}
            <Select
              aria-label={t("Automatic model unloading")}
              value={runtime?.idle_minutes || 0}
              disabled={busy || !runtime}
              onValueChange={(nextValue) =>
                void act(
                  "/runtime/preferences",
                  { idle_minutes: Number(nextValue) },
                  "PUT",
                )
              }
            >
              <option value={0}>{t("Keep loaded (default)")}</option>
              {[1, 5, 15, 30, 60].map((n) => (
                <option key={n} value={n}>
                  {t("Unload after ")}
                  {n} {n === 1 ? t("minute") : t("minutes")}
                </option>
              ))}
            </Select>
          </label>
          <button
            className="button secondary"
            disabled={busy || !runtime?.alive}
            onClick={() => void act("/runtime/restart")}
          >
            <RotateCcw size={14} />
            {t("Reset worker")}
          </button>
          <p className="field-hint">
            {runtime?.idle_minutes
              ? t(
                  "The model unloads after {value0} idle {value1}. Your next message loads it again.",
                  {
                    value0: runtime.idle_minutes,
                    value1: runtime.idle_minutes === 1 ? "minute" : "minutes",
                  },
                )
              : t(
                  "The last chat you send a message in keeps its model ready. Opening other chats or changing their settings does not switch the loaded model. It keeps using memory until you unload it or run another model.",
                )}
          </p>
          <p className="field-hint">
            {t(
              "Reset stops the active model task; the next request starts a fresh worker. RAM includes child processes. GPU values measure the PyTorch allocator; llama.cpp GPU memory is currently unavailable (?).",
            )}
          </p>
        </>
      )}
      {(error || refreshError || focus?.error) && (
        <p className="error" role="alert">
          {error || refreshError || focus?.error}
        </p>
      )}
    </section>
  );
}
