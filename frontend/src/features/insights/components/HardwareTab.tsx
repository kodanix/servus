import { serverText } from "../../../shared/i18n/messages";
import { getLocale, t } from "../../../shared/i18n";

import { HardwareBenchmark } from "../HardwareBenchmark";

import { api } from "../../../shared/api/client";
import { formatBytes as bytes } from "../../../shared/lib/format";
import { Bars, Timeline } from "../Charts";

import { BenchmarkPanel } from "../../workspace/BenchmarkPanel";

import type { InsightsPageController } from "../useInsightsController";
type Props = Pick<
  InsightsPageController,
  | "tab"
  | "hardware"
  | "setHardware"
  | "live"
  | "busy"
  | "savingPreferences"
  | "refresh"
  | "run"
  | "onText"
>;
export function HardwareTab({
  tab,
  hardware,
  setHardware,
  live,
  busy,
  savingPreferences,
  refresh,
  run,
  onText,
}: Props) {
  return (
    <>
      {tab === "hardware" && hardware && (
        <>
          <HardwareBenchmark hardware={hardware} onRefresh={refresh} />
          <BenchmarkPanel />
          <div className="insight-grid">
            <section className="insight-panel">
              <h2>{t("Your machine")}</h2>
              <dl className="hardware-facts">
                <dt>{t("Processor")}</dt>
                <dd>{hardware.cpu_name}</dd>
                <dt>{t("Cores / threads")}</dt>
                <dd>
                  {hardware.cores} / {hardware.threads}
                </dd>
                <dt>{t("System memory")}</dt>
                <dd>
                  {bytes(hardware.ram_total)} · {bytes(hardware.ram_available)}{" "}
                  {t("available")}
                </dd>
                <dt>{t("Graphics")}</dt>
                <dd>{hardware.gpu.name}</dd>
                <dt>{t("GPU memory")}</dt>
                <dd>{bytes(hardware.gpu.total_bytes)}</dd>
                <dt>{t("Data drive")}</dt>
                <dd>
                  {bytes(hardware.disk_free)}
                  {t(" free of")} {bytes(hardware.disk_total)}
                </dd>
              </dl>
            </section>
            <section className="insight-panel starter-panel">
              <p className="eyebrow">{t("RECOMMENDED FIRST MODEL")}</p>
              <h2>{hardware.starter.repo.split("/")[1]}</h2>
              <p>
                {t("Apache-2.0 · about ")}
                {hardware.starter.size_gb}
                {t(" GB download")}
              </p>
              <p className="muted">
                {t(
                  "Selected for this machine's memory. The included Servus guide skill helps explain settings and local workflows.",
                )}
              </p>
              <button className="button primary" onClick={onText}>
                {t("Open Chat setup")}
              </button>
              <a
                href={hardware.starter.source}
                target="_blank"
                rel="noreferrer"
              >
                {t("Pinned model & license ↗")}
              </a>
            </section>
            <section className="insight-panel">
              <h2>{t("Optional hardware hints")}</h2>
              <label className="preference-row">
                <span>
                  {t("Warn when a selected model may be too large")}
                  <small>
                    {t(
                      "Off by default. Advisory only; your settings stay in your control.",
                    )}
                  </small>
                </span>
                <input
                  aria-label={t("Hardware warnings")}
                  type="checkbox"
                  checked={hardware.warnings_enabled}
                  disabled={busy}
                  onChange={(e) => {
                    const enabled = e.target.checked;
                    savingPreferences.current = true;
                    setHardware({ ...hardware, warnings_enabled: enabled });
                    void run(async () => {
                      try {
                        await api(
                          "/insights/preferences",
                          { warnings_enabled: enabled },
                          "PUT",
                        );
                      } catch (error) {
                        setHardware(hardware);
                        throw error;
                      } finally {
                        savingPreferences.current = false;
                      }
                      await refresh();
                    });
                  }}
                />
              </label>
              <p className="field-hint">
                {t(
                  "Capacity estimates cannot predict every model or workload. Memory use grows with context, resolution, adapters and batch size.",
                )}
              </p>
            </section>
          </div>
          <div className="profile-grid">
            {hardware.profiles.map((p) => (
              <section className="insight-panel" key={p.name}>
                <span className="category-chip">{t(p.fit)}</span>
                <h2>{t(p.name)}</h2>
                <strong>{serverText(p.settings)}</strong>
                <p className="muted">{serverText(p.note)}</p>
              </section>
            ))}
          </div>
          <div className="insight-grid">
            <section className="insight-panel">
              <h2>{t("CPU usage · live")}</h2>
              <Timeline
                label={t("CPU percent")}
                data={live.map((s) => ({
                  date: new Date(s.timestamp * 1000).toLocaleTimeString(
                    getLocale(),
                  ),
                  value: s.cpu_percent,
                }))}
              />
            </section>
            <section className="insight-panel">
              <h2>{t("Memory usage · live")}</h2>
              <Bars
                format={bytes}
                data={[
                  {
                    name: t("System RAM used"),
                    value: live.at(-1)?.ram_used || 0,
                  },
                  {
                    name: t("Servus process RAM"),
                    value: live.at(-1)?.process_ram || 0,
                  },
                  {
                    name: t("GPU memory used"),
                    value: live.at(-1)?.gpu.used_bytes || 0,
                  },
                ]}
              />
              <p className="field-hint">
                {t(
                  "System and GPU values include other applications. The process figure covers the Servus backend only.",
                )}
              </p>
            </section>
          </div>
        </>
      )}
    </>
  );
}
