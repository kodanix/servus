import { serverText } from "../../shared/i18n/messages";
import { getLocale, t } from "../../shared/i18n";

import { useEffect, useState } from "react";
import { Gauge, LoaderCircle, Play, X } from "lucide-react";
import { api, errorMessage } from "../../shared/api/client";
import { changed, subscribeChanges } from "../../shared/api/changes";
import { useJobs } from "../../shared/api/resources";
import { formatBytes } from "../../shared/lib/format";
import { Select } from "../../shared/ui/Select";

type Measurement = {
  id: string;
  model_id: string;
  profile?: string;
  measured?: boolean;
  error?: string;
  created_at: string;
  first_token_seconds?: number;
  load_seconds?: number;
  decode_tokens_per_second?: number;
  worker_peak_rss_bytes?: number;
  gpu_peak_bytes?: number;
  settings: { context_window: number };
  runtime_config?: { gpu_layers?: number };
  workload?: string;
};
const choices = [
  {
    id: "speed",
    label: t("Speed"),
    description: t("A smaller context with priority on GPU placement."),
  },
  {
    id: "balanced",
    label: t("Balanced"),
    description: t("More working context for everyday tasks."),
  },
  {
    id: "long-context",
    label: t("Long context"),
    description: t("The largest context verified in this comparison."),
  },
];

export function PerformanceProfiles({
  modelId,
  chatId,
  disabled,
  onApplied,
}: {
  modelId: string;
  chatId?: string;
  disabled?: boolean;
  onApplied?: () => void;
}) {
  const [results, setResults] = useState<Measurement[]>([]);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [workload, setWorkload] = useState("short");
  const { data: jobs } = useJobs();
  const running = jobs.find(
    (job) =>
      job.kind === "benchmark-compare" &&
      ["queued", "running"].includes(job.status),
  );
  useEffect(() => {
    let active = true;
    const refresh = () =>
      api<Measurement[]>("/benchmarks")
        .then((values) => {
          if (active) setResults(values);
        })
        .catch((cause) => {
          if (active) setError(errorMessage(cause));
        });
    void refresh();
    const unsubscribe = subscribeChanges((change) => {
      if (changed(change, ["benchmark"])) void refresh();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [modelId]);
  return (
    <section
      className="performance-profiles"
      aria-label={t("Measured performance profiles")}
    >
      <h3>
        <Gauge size={17} />
        {t(" Measured performance")}
      </h3>
      <p className="field-hint">
        {t(
          "Compare three configurations on this computer. Each gets one cold run and one warm run with the selected workload. This temporarily unloads the current model.",
        )}
      </p>
      <label>
        {t("Comparison workload")}
        <Select
          value={workload}
          onValueChange={setWorkload}
          disabled={!!running || pending}
        >
          <option value="short">{t("Quick reply")}</option>
          <option value="documents">{t("Document summary")}</option>
          <option value="tools">{t("Tool selection")}</option>
        </Select>
      </label>
      <div className="performance-profile-grid">
        {choices.map((choice) => {
          const result = results.find(
            (item) =>
              item.model_id === modelId &&
              item.profile === choice.id &&
              (item.workload || "short") === workload,
          );
          return (
            <article key={choice.id}>
              <strong>{choice.label}</strong>
              <p>{choice.description}</p>
              {result?.measured ? (
                <>
                  <dl>
                    <dt>{t("Context")}</dt>
                    <dd>
                      {result.settings.context_window.toLocaleString(
                        getLocale(),
                      )}
                    </dd>
                    <dt>{t("Cold load")}</dt>
                    <dd>
                      {result.load_seconds == null
                        ? t("Not reported")
                        : t("{value0}s", {
                            value0: result.load_seconds.toFixed(2),
                          })}
                    </dd>
                    <dt>{t("First token")}</dt>
                    <dd>
                      {result.first_token_seconds == null
                        ? t("Not reported")
                        : t("{value0}s", {
                            value0: result.first_token_seconds.toFixed(2),
                          })}
                    </dd>
                    <dt>{t("Decode speed")}</dt>
                    <dd>
                      {result.decode_tokens_per_second == null
                        ? t("Not reported")
                        : t("{value0} tok/s", {
                            value0: result.decode_tokens_per_second.toFixed(1),
                          })}
                    </dd>
                    <dt>{t("Peak RAM")}</dt>
                    <dd>{formatBytes(result.worker_peak_rss_bytes)}</dd>
                    <dt>{t("Peak GPU")}</dt>
                    <dd>{formatBytes(result.gpu_peak_bytes)}</dd>
                  </dl>
                  <small>
                    {new Date(result.created_at).toLocaleString(getLocale())}
                  </small>
                  {chatId && (
                    <button
                      className="button secondary"
                      disabled={disabled || pending || !!running}
                      onClick={async () => {
                        setPending(true);
                        setError("");
                        try {
                          await api(
                            `/benchmarks/${result.id}/chats/${chatId}`,
                            {},
                          );
                          onApplied?.();
                        } catch (cause) {
                          setError(errorMessage(cause));
                        } finally {
                          setPending(false);
                        }
                      }}
                    >
                      {t("Use this configuration")}
                    </button>
                  )}
                </>
              ) : (
                <p className="field-hint">
                  {(result?.error && serverText(result.error)) ||
                    t("Not measured yet")}
                </p>
              )}
            </article>
          );
        })}
      </div>
      {running ? (
        <div className="performance-progress" role="status">
          <LoaderCircle size={16} className="spin" />
          <span>{serverText(running.message)}</span>
          <progress value={running.progress} max={100} />
          <button
            className="icon-button"
            aria-label={t("Cancel comparison")}
            onClick={() =>
              void api(`/jobs/${running.id}/cancel`, {}).catch((cause) =>
                setError(errorMessage(cause)),
              )
            }
          >
            <X size={15} />
          </button>
        </div>
      ) : (
        <button
          className="button secondary"
          disabled={!modelId || disabled || pending}
          onClick={async () => {
            setPending(true);
            setError("");
            try {
              await api("/benchmarks/compare", { model_id: modelId, workload });
            } catch (cause) {
              setError(errorMessage(cause));
            } finally {
              setPending(false);
            }
          }}
        >
          <Play size={14} />
          {t(" Compare configurations")}
        </button>
      )}
      <p className="field-hint">
        {t(
          "These names describe the tested settings, not a guaranteed speed ranking. Larger context can be slower. Memory and timings depend on other running apps. Applying a choice sets this chat's context and the model's shared GPU configuration.",
        )}
      </p>
      {error && (
        <p className="error-inline" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
