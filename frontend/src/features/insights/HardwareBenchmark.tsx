import { serverText } from "../../shared/i18n/messages";
import { getLocale, t } from "../../shared/i18n";

import { Download, Gauge, Play, Square } from "lucide-react";
import { useEffect, useState } from "react";
import { api, errorMessage } from "../../shared/api/client";
import type { Job } from "../../shared/api/types";
import { isActive } from "../../shared/api/types";
import { downloadJson } from "../../shared/lib/download";
import { Bars, Timeline } from "./Charts";
import type { Hardware } from "./types";

export type ComputeResult = {
  id: string;
  created_at: string;
  suite: string;
  score: number;
  device: string;
  fingerprint: string;
  torch_version: string;
  precision: string;
  warnings: string[];
  devices: {
    device: string;
    name: string;
    score: number;
    threads: number;
    cases: {
      name: string;
      median_seconds: number;
      rate: number;
      unit: string;
      spread_ratio: number;
    }[];
  }[];
};

export function HardwareBenchmark({
  hardware,
  onRefresh,
}: {
  hardware: Hardware;
  onRefresh: () => Promise<void>;
}) {
  const [job, setJob] = useState<Job | null>(null),
    [history, setHistory] = useState<ComputeResult[]>([]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    let previous = "";
    const poll = async () => {
      try {
        const [jobs, results] = await Promise.all([
          api<Job[]>("/activity"),
          api<ComputeResult[]>("/insights/benchmarks"),
        ]);
        if (!alive) return;
        const latest =
          jobs.find((j) => j.kind === "hardware-benchmark") || null;
        setJob(latest);
        setHistory(results);
        const key = latest ? latest.id + latest.status : "";
        if (key !== previous) {
          previous = key;
          await onRefresh();
        }
      } catch (e) {
        if (alive) setError(errorMessage(e));
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), 2000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [onRefresh]);
  const result = hardware.benchmark;
  const running = !!job && isActive(job);
  const comparable = result
    ? history
        .filter(
          (r) =>
            r.suite === result.suite && r.fingerprint === result.fingerprint,
        )
        .slice(0, 10)
        .reverse()
    : [];
  async function start() {
    setBusy(true);
    setError("");
    try {
      setJob(await api<Job>("/insights/benchmark", {}));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  function download() {
    downloadJson(result, "servus-compute-benchmark.json");
  }
  return (
    <section className="insight-panel compute-benchmark">
      <header>
        <div>
          <p className="eyebrow">{t("MEASURED ON YOUR MACHINE")}</p>
          <h2>
            <Gauge size={23} />
            {t(" PC benchmark")}
          </h2>
          <p>
            {t("Fixed workloads. Five samples. A score that can keep growing.")}
          </p>
        </div>
        <button
          className="button primary"
          disabled={busy || running}
          onClick={() => void start()}
        >
          <Play size={15} />
          {result ? t("Run PC benchmark again") : t("Run PC benchmark")}
        </button>
      </header>
      {error && (
        <p className="error-inline" role="alert">
          {error}
        </p>
      )}
      {running && (
        <div className="compute-progress">
          <span>{serverText(job.message)}</span>
          <progress max={100} value={job.progress} />
          <button
            className="text-button"
            onClick={() =>
              void api(`/jobs/${job.id}/cancel`, {}).catch((e) =>
                setError(errorMessage(e)),
              )
            }
          >
            <Square size={12} />
            {t(" Stop benchmark")}
          </button>
        </div>
      )}
      {job && ["failed", "cancelled"].includes(job.status) && (
        <p className="field-hint">{serverText(job.message)}</p>
      )}
      <div className="compute-overview">
        <div className="compute-score">
          <strong>
            {hardware.score === null
              ? "—"
              : hardware.score.toLocaleString(getLocale(), {
                  maximumFractionDigits: 0,
                })}
          </strong>
          <span>
            {result
              ? t("Servus compute v1 · no score ceiling")
              : t("Not measured yet")}
          </span>
        </div>
        <div>
          <p>{hardware.method}</p>
          <p className="field-hint">
            {t(
              "The test temporarily unloads the active model and runs in the isolated worker. It takes about 20–60 seconds. Keep other demanding apps idle for consistent results.",
            )}
          </p>
        </div>
      </div>
      {result && (
        <>
          <div className="compute-results">
            {result.devices.map((device) => (
              <section key={device.device}>
                <h3>
                  {device.device.toUpperCase()}{" "}
                  <strong>
                    {device.score.toLocaleString(getLocale(), {
                      maximumFractionDigits: 0,
                    })}
                  </strong>
                </h3>
                <p className="field-hint">
                  {device.name} · {result.precision}
                </p>
                <Bars
                  data={device.cases.map((c) => ({
                    name: c.name,
                    value: (1000 * 0.01) / c.median_seconds,
                  }))}
                />
                <div className="compute-timings">
                  {device.cases.map((c) => (
                    <div key={c.name}>
                      <span>{c.name}</span>
                      <strong>
                        {(c.median_seconds * 1000).toFixed(3)}
                        {t(" ms")}
                      </strong>
                      <small>
                        {c.rate.toFixed(1)} {c.unit}
                      </small>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
          {result.warnings.map((w) => (
            <p className="field-hint" key={w}>
              {w}
            </p>
          ))}
          <div className="compute-result-footer">
            <span>
              {new Date(result.created_at).toLocaleString(getLocale())}
              {t(" · PyTorch")} {result.torch_version}
            </span>
            <button className="text-button" onClick={download}>
              <Download size={14} />
              {t(" Export measurements")}
            </button>
          </div>
          {comparable.length > 1 && (
            <Timeline
              label={t("PC benchmark history")}
              data={comparable.map((r) => ({
                date: new Date(r.created_at).toLocaleString(getLocale()),
                value: r.score,
              }))}
            />
          )}
        </>
      )}
      <details className="compute-method">
        <summary>{t("How the score is calculated")}</summary>
        <p>
          {t(
            "For each device, Servus measures a 1,024 × 1,024 matrix multiplication, a 4,096 × 4,096 matrix-vector multiplication, and a 64 MiB memory copy. All use FP32; TF32 is off. Warmups and accelerator synchronization are included in the timing procedure.",
          )}
        </p>
        <p>
          {t(
            "Score = 1,000 × geometric mean of (10 milliseconds ÷ median workload time). The 10 ms reference fixes the scale; it is not an invented reference PC. Twice as fast across all three workloads means twice the score. There is no 100-point cap.",
          )}
        </p>
        <p>
          {t(
            "The headline uses the faster device's complete suite. CPU and GPU results remain separate. This is Servus's own compute index, not an AnTuTu or SPEC score. Use the model benchmark below for real tokens/s and latency; use memory estimates to judge whether a model fits.",
          )}
        </p>
      </details>
    </section>
  );
}
