import { Moon, RotateCcw } from "lucide-react";
import { useState } from "react";
import { api, errorMessage } from "../../shared/api/client";
import type { RuntimeResponse } from "../../shared/api/generated";
import { runtimeResource, useRuntime } from "../../shared/api/resources";
import { t } from "../../shared/i18n";
import { formatBytes } from "../../shared/lib/format";
import { friendlyModelName } from "../../shared/lib/modelNames";
import { Select } from "../../shared/ui/Select";
import { SettingRow } from "../../shared/ui/SettingRow";

/** Which model is awake now, and when it may go to sleep to free memory. */
export function RuntimePanel() {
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
  const awake = !!runtime?.alive && !!runtime.model_name;
  const loading = focus?.phase === "loading" || focus?.phase === "waiting";
  const problem = error || refreshError || focus?.error;
  return (
    <section className="runtime-panel" aria-label={t("Model memory")}>
      <SettingRow
        title={
          loading
            ? t("A model is waking up…")
            : awake
              ? t("{value0} is awake", {
                  value0: friendlyModelName(runtime.model_name!),
                })
              : t("No model is awake")
        }
        text={
          awake
            ? t("Uses {value0} of memory. It answers right away.", {
                value0: formatBytes(
                  (runtime.rss_bytes || 0) + (runtime.gpu_allocated_bytes || 0),
                  "?",
                ),
              })
            : t("Your next message wakes it up.")
        }
      >
        <button
          className="button secondary"
          disabled={busy || !awake || runtime.busy}
          onClick={() => void act("/runtime/unload")}
        >
          <Moon size={16} />
          {t("Put to sleep")}
        </button>
      </SettingRow>
      <SettingRow
        title={t("Sleep when not used")}
        text={t("Frees memory for other programs.")}
      >
        <Select
          aria-label={t("Sleep when not used")}
          value={runtime?.idle_minutes || 0}
          disabled={busy || !runtime}
          onValueChange={(minutes) =>
            void act(
              "/runtime/preferences",
              { idle_minutes: Number(minutes) },
              "PUT",
            )
          }
        >
          <option value={0}>{t("Never")}</option>
          <option value={1}>{t("After 1 minute")}</option>
          {[5, 15, 30, 60].map((n) => (
            <option key={n} value={n}>
              {t("After {value0} minutes", { value0: n })}
            </option>
          ))}
        </Select>
      </SettingRow>
      <SettingRow
        title={t("A model is stuck?")}
        text={t("Stops what it is doing and starts it fresh.")}
      >
        <button
          className="button secondary"
          disabled={busy || !runtime?.alive}
          onClick={() => void act("/runtime/restart")}
        >
          <RotateCcw size={16} />
          {t("Restart the model")}
        </button>
      </SettingRow>
      {problem && (
        <p className="error-inline" role="alert">
          {problem}
        </p>
      )}
    </section>
  );
}
