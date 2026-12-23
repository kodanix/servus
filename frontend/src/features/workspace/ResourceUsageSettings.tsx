import { useState, useSyncExternalStore } from "react";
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
  const { data, error } = useSyncExternalStore(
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
    <section className="resource-settings" aria-label={t("Computer usage")}>
      <strong>{t("How much of this computer may Servus use?")}</strong>
      <fieldset className="resource-levels" disabled={!data || saving}>
        <legend className="sr-only">{t("Computer usage")}</legend>
        {(
          [
            ["low", t("A little")],
            ["moderate", t("Balanced")],
            ["high", t("A lot")],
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
      <p className="field-hint" role="status">
        {saving
          ? t("Saving…")
          : selected === "low"
            ? t("Leaves the most room for other programs. Answers are slower.")
            : selected === "high"
              ? t("Fastest answers. Other programs may feel slow.")
              : t("Good answers while you keep working in other programs.")}
      </p>
      {(failure || error) && (
        <p className="error-inline" role="alert">
          {failure || error}
        </p>
      )}
    </section>
  );
}
