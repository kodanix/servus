import { getLocale, t } from "../../shared/i18n";

import { modelsApi } from "../models/api";
import { Gauge, Play } from "lucide-react";
import { useEffect, useState } from "react";
import { api, errorMessage } from "../../shared/api/client";
import { formatBytes as size } from "../../shared/lib/format";
import { Select } from "../../shared/ui/Select";
import type { TextModel } from "../chat/types";
import { PerformanceProfiles } from "./PerformanceProfiles";

type Result = {
  id: string;
  model_name: string;
  created_at: string;
  first_token_seconds?: number;
  tokens_per_second?: number;
  decode_tokens_per_second?: number;
  load_seconds: number;
  worker_peak_rss_bytes?: number;
  gpu_peak_bytes?: number;
  output_tokens: number;
  warm_start: boolean;
  workload?: string;
  input_tokens?: number;
  prompt_cached_tokens?: number;
  configuration: { context_window: number; max_tokens: number };
};
export function BenchmarkPanel() {
  const [models, setModels] = useState<TextModel[]>([]),
    [results, setResults] = useState<Result[]>([]);
  const [model, setModel] = useState(""),
    [context, setContext] = useState(2048),
    [tokens, setTokens] = useState(128);
  const [cold, setCold] = useState(true),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [error, setError] = useState("");
  const [workload, setWorkload] = useState("short");
  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      try {
        const [m, r] = await Promise.all([
          modelsApi.text(),
          api<Result[]>("/benchmarks"),
        ]);
        if (alive) {
          setModels(m);
          setResults(r);
          setModel((old) => old || m[0]?.id || "");
        }
      } catch (e) {
        if (alive) setError(errorMessage(e));
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 4000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);
  return (
    <section
      className="ops-card benchmark-panel"
      aria-label={t("Measured model performance")}
    >
      <div className="ops-section-heading">
        <Gauge size={21} />
        <div>
          <p className="eyebrow">{t("MEASURE ON YOUR MACHINE")}</p>
          <h2>{t("Model benchmark")}</h2>
        </div>
      </div>
      <p>
        {t(
          "A short, optional text run using a fixed prompt. Results apply to this model and configuration; context is a limit, not a fully filled prompt.",
        )}
      </p>
      <form
        className="ops-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          setNotice("");
          try {
            await api("/benchmarks", {
              model_id: model,
              context_window: context,
              max_tokens: tokens,
              cold_start: cold,
              workload,
            });
            setNotice(
              t(
                "Benchmark queued. Follow progress or stop it from the task banner.",
              ),
            );
          } catch (err) {
            setError(errorMessage(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          {t("Text model")}
          <Select
            value={model}
            onValueChange={(nextValue) => setModel(nextValue)}
            aria-label={t("Benchmark model")}
          >
            {!models.length && (
              <option value="">{t("Import a text model first")}</option>
            )}
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </Select>
        </label>
        <label>
          {t("Context limit")}
          <Select
            value={context}
            onValueChange={(nextValue) => setContext(+nextValue)}
          >
            {[1024, 2048, 4096, 8192].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </Select>
        </label>
        <label>
          {t("Reply tokens")}
          <Select
            value={tokens}
            onValueChange={(nextValue) => setTokens(+nextValue)}
          >
            {[32, 64, 128, 256].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </Select>
        </label>
        <label>
          {t("Workload")}
          <Select value={workload} onValueChange={setWorkload}>
            <option value="short">{t("Quick reply")}</option>
            <option value="documents">{t("Document summary")}</option>
            <option value="tools">{t("Tool selection")}</option>
          </Select>
        </label>
        <label className="ops-check">
          <input
            type="checkbox"
            checked={cold}
            onChange={(e) => setCold(e.target.checked)}
          />
          {t("Measure a cold start")}
        </label>
        <button className="button primary" disabled={busy || !model}>
          <Play size={15} />
          {t("Run benchmark")}
        </button>
      </form>
      {notice && (
        <p role="status" className="ops-notice">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {!results.length ? (
        <p className="field-hint">
          {t(
            "No measurements yet. The hardware score remains a capacity estimate.",
          )}
        </p>
      ) : (
        <div className="ops-table-wrap">
          <table className="ops-table">
            <thead>
              <tr>
                <th>{t("Model / configuration")}</th>
                <th>{t("Load")}</th>
                <th>{t("First token")}</th>
                <th>{t("Tokens/s")}</th>
                <th>{t("Peak RAM / GPU")}</th>
              </tr>
            </thead>
            <tbody>
              {results.map((r) => (
                <tr key={r.id}>
                  <td>
                    <strong>{r.model_name}</strong>
                    <small>
                      {r.warm_start ? t("Warm") : t("Cold")} ·{" "}
                      {r.configuration.context_window}
                      {t(" context ·")} {r.output_tokens}/
                      {r.configuration.max_tokens}
                      {t(" tokens")}
                      <br />
                      {t("Input tokens")}: {r.input_tokens ?? "—"} ·{" "}
                      {t("Cached tokens")}: {r.prompt_cached_tokens ?? "—"}
                      <br />
                      {r.workload === "documents"
                        ? t("Documents")
                        : r.workload === "tools"
                          ? t("Tool decisions")
                          : t("Short chat")}
                      <br />
                      {new Date(r.created_at).toLocaleString(getLocale())}
                    </small>
                  </td>
                  <td>
                    {r.load_seconds.toFixed(2)}
                    {t("s")}
                  </td>
                  <td>
                    {r.first_token_seconds == null
                      ? "—"
                      : t("{value0}s", {
                          value0: r.first_token_seconds.toFixed(2),
                        })}
                  </td>
                  <td>
                    {r.tokens_per_second ?? "—"}
                    <small>
                      {t("decode ")}
                      {r.decode_tokens_per_second ?? "—"}
                    </small>
                  </td>
                  <td>
                    {size(r.worker_peak_rss_bytes)}
                    <small>
                      {size(r.gpu_peak_bytes)}
                      {t(" GPU")}
                    </small>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {model && <PerformanceProfiles modelId={model} />}
      <p className="field-hint">
        {t(
          "First-token time starts after loading and tokenization. Tokens/s includes prompt processing; decode speed excludes the first token. RAM is sampled every 0.5 seconds; GPU peak uses the PyTorch allocator.",
        )}
      </p>
    </section>
  );
}
