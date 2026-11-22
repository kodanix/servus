import { useState, useSyncExternalStore } from "react";
import { Gauge, LoaderCircle } from "lucide-react";
import { api, ApiError, errorMessage } from "../../shared/api/client";
import { createResource } from "../../shared/api/resource";
import { subscribeChanges } from "../../shared/api/changes";
import { number, t } from "../../shared/i18n";
import type { ResourceStatus } from "../../shared/api/generated";

const resource = createResource<ResourceStatus | null>(
  async (signal) => {
    try {
      return await api<ResourceStatus>(
        "/system/resources",
        undefined,
        "GET",
        signal,
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 404)
        throw new Error(
          t(
            "Restart Servus to enable system usage presets. Your saved work is kept.",
          ),
        );
      throw error;
    }
  },
  null,
  0,
  (invalidate) =>
    subscribeChanges((change) => {
      if (
        change.reset ||
        change.records.some(
          ([kind, id]) => kind === "settings" && id === "resources",
        )
      )
        invalidate();
    }),
);

export function ResourceUsageSettings() {
  const { data, error, loading } = useSyncExternalStore(
    resource.subscribe,
    resource.getSnapshot,
  );
  const [pending, setPending] = useState<NonNullable<
    ResourceStatus["level"]
  > | null>(null);
  const saving = pending !== null;
  const selected = pending ?? data?.level;
  const [failure, setFailure] = useState("");
  async function choose(level: NonNullable<ResourceStatus["level"]>) {
    if (!data || saving || level === data.level) return;
    setPending(level);
    setFailure("");
    try {
      resource.replace(
        await api<ResourceStatus>("/system/resources", { level }, "PUT"),
      );
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setPending(null);
    }
  }
  return (
    <section
      className="app-settings-section resource-settings"
      data-settings-section="System usage"
      aria-label={t("System usage")}
    >
      <div className="app-settings-heading">
        <h3>
          <Gauge size={16} aria-hidden="true" />
          {t("System usage")}
        </h3>
        {(saving || (!data && loading)) && (
          <LoaderCircle
            size={15}
            className="spin"
            aria-label={!data ? t("Loading…") : t("Saving…")}
          />
        )}
      </div>
      <fieldset className="resource-levels" disabled={!data || saving}>
        <legend className="sr-only">{t("System usage")}</legend>
        {(
          [
            ["low", t("Low")],
            ["moderate", t("Moderate")],
            ["high", t("High")],
          ] as const
        ).map(([level, label]) => (
          <label
            key={level}
            className={`resource-level ${selected === level ? "selected" : ""}`}
          >
            <input
              type="radio"
              name="system-usage"
              value={level}
              checked={selected === level}
              onChange={() => void choose(level)}
              aria-label={label}
            />
            <strong>{label}</strong>
            <span>
              {data
                ? number(data.targets[level] / 100, { style: "percent" })
                : "—"}
            </span>
          </label>
        ))}
      </fieldset>
      {data && (
        <div className="resource-setting-summary" role="status">
          <span>
            {t("CPU threads: {used} / {total}", {
              used: data.cpu_threads,
              total: data.cpu_total,
            })}
          </span>
          <span>{t("Applies to the next model operation.")}</span>
        </div>
      )}
      <details className="resource-setting-details">
        <summary>{t("What does this control?")}</summary>
        <p>
          {t(
            "Targets local model memory and CPU threads. Moderate leaves room for other apps. High gives Servus more room.",
          )}
        </p>
        <p>
          {t(
            "These are allocation targets, not a hard limit on total app usage. GPU activity can still reach 100%. Manual context bypasses automatic memory planning.",
          )}
        </p>
      </details>
      {(failure || error) && (
        <p className="error-inline" role="alert">
          {failure || error}
        </p>
      )}
    </section>
  );
}
