import { Play } from "lucide-react";
import { useEffect, useState } from "react";
import { api, errorMessage } from "../../shared/api/client";
import { useJobs } from "../../shared/api/resources";
import type { Job } from "../../shared/api/types";
import { isActive } from "../../shared/api/types";
import { getLocale, number, t } from "../../shared/i18n";
import { serverText } from "../../shared/i18n/messages";
import { useAdvancedFeatures } from "../../shared/lib/advancedFeatures";
import { formatBytes } from "../../shared/lib/format";
import { friendlyModelName } from "../../shared/lib/modelNames";
import { Select } from "../../shared/ui/Select";
import type { TextModel } from "../chat/types";
import { modelsApi } from "../models/api";
import "./operations.css";
import { PerformanceProfiles } from "./PerformanceProfiles";

type Result = {
  id: string;
  model_id: string;
  model_name: string;
  created_at: string;
  first_token_seconds?: number;
  decode_tokens_per_second?: number;
  load_seconds: number;
  worker_peak_rss_bytes?: number;
  profile?: string;
};

/** Around three quarters of a word per token holds well enough for a plain comparison. */
const wordsPerSecond = (result: Result) =>
  (result.decode_tokens_per_second || 0) * 0.75;

function verdict(words: number) {
  if (words >= 12) return t("Very fast. Answers appear quicker than you read.");
  if (words >= 4) return t("Good. About as fast as you read.");
  return t("Slow. A smaller model would feel better on this computer.");
}

/** One button that says in plain words how fast a chat model is here. */
export function BenchmarkPanel() {
  const advanced = useAdvancedFeatures();
  const [models, setModels] = useState<TextModel[]>([]);
  const [results, setResults] = useState<Result[]>([]);
  const [model, setModel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { data: jobs } = useJobs();
  const running = jobs.find(
    (job: Job) => job.kind === "benchmark" && isActive(job),
  );
  useEffect(() => {
    let alive = true;
    void Promise.all([modelsApi.text(), api<Result[]>("/benchmarks")])
      .then(([found, measured]) => {
        if (!alive) return;
        setModels(found);
        setResults(measured);
        setModel((old) => old || found[0]?.id || "");
      })
      .catch((e) => alive && setError(errorMessage(e)));
    return () => {
      alive = false;
    };
  }, [running?.id]);
  async function run(path: string, body: object) {
    setBusy(true);
    setError("");
    try {
      await api(path, body);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="ops-card speed-test"
      aria-label={t("How fast is my model?")}
    >
      <h2>{t("How fast is my model?")}</h2>
      <p>{t("Servus writes a short answer and measures it.")}</p>
      <div className="speed-form">
        <Select
          value={model}
          onValueChange={setModel}
          aria-label={t("Model to test")}
          disabled={!!running}
        >
          {!models.length && <option value="">{t("No chat model yet")}</option>}
          {models.map((item) => (
            <option key={item.id} value={item.id}>
              {friendlyModelName(item.name)}
            </option>
          ))}
        </Select>
        {running ? (
          <button
            className="button secondary"
            disabled={busy}
            onClick={() => void run(`/jobs/${running.id}/cancel`, {})}
          >
            {t("Stop")}
          </button>
        ) : (
          <button
            className="button primary"
            disabled={busy || !model}
            onClick={() =>
              void run("/benchmarks", {
                model_id: model,
                context_window: 2048,
                max_tokens: 128,
                cold_start: true,
                workload: "short",
              })
            }
          >
            <Play size={16} />
            {t("Test speed")}
          </button>
        )}
      </div>
      {running && (
        <div className="speed-progress" role="status">
          <span>{serverText(running.message)}</span>
          <progress max={100} value={running.progress} />
        </div>
      )}
      {error && (
        <p role="alert" className="error-inline">
          {error}
        </p>
      )}
      <ul className="speed-results">
        {results
          .filter((result) => !result.profile)
          .slice(0, 8)
          .map((result) => (
            <li key={result.id}>
              <span className="speed-number">
                <strong>
                  {number(wordsPerSecond(result), { maximumFractionDigits: 1 })}
                </strong>
                {t("words per second")}
              </span>
              <span>
                <strong>{friendlyModelName(result.model_name)}</strong>
                <span>{verdict(wordsPerSecond(result))}</span>
                <small>
                  {t(
                    "Wakes up in {value0} s, first word after {value1} s, uses {value2}",
                    {
                      value0: number(result.load_seconds, {
                        maximumFractionDigits: 1,
                      }),
                      value1: number(result.first_token_seconds || 0, {
                        maximumFractionDigits: 1,
                      }),
                      value2: formatBytes(result.worker_peak_rss_bytes, "?"),
                    },
                  )}
                </small>
              </span>
              <time dateTime={result.created_at}>
                {new Date(result.created_at).toLocaleDateString(getLocale())}
              </time>
            </li>
          ))}
      </ul>
      {advanced && model && <PerformanceProfiles modelId={model} />}
    </section>
  );
}
