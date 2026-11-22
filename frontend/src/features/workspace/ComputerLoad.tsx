import { t } from "../../shared/i18n";
import { useState } from "react";
import { useHardware } from "../../shared/api/resources";
import { formatBytes } from "../../shared/lib/format";
import { Modal } from "../../shared/ui/Modal";
import "./computer-load.css";

function percent(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(100, Math.max(0, value))
    : null;
}

function ratio(used: number | null | undefined, total: number | undefined) {
  return used != null && total && total > 0
    ? percent((used / total) * 100)
    : null;
}

function level(value: number | null) {
  if (value === null) return { tone: "unknown", label: t("Unavailable") };
  if (value >= 90) return { tone: "critical", label: t("Very high") };
  if (value >= 75) return { tone: "high", label: t("High") };
  if (value >= 50) return { tone: "moderate", label: t("Moderate") };
  return { tone: "good", label: t("Low") };
}

export function ComputerLoad({
  connected,
  application = false,
}: {
  connected: boolean;
  application?: boolean;
}) {
  const { data, error } = useHardware();
  const [open, setOpen] = useState(false);
  const available =
    connected && !error && !!data && Date.now() / 1000 - data.timestamp < 15;
  const title = application ? t("Servus resources") : t("Computer load");
  const app = data?.app;
  const readings = (
    application
      ? [
          {
            name: "CPU",
            value: percent(app?.cpu_percent),
            detail: t("Share of total processor capacity"),
          },
          {
            name: "RAM",
            value: ratio(app?.ram_bytes, data?.ram_total),
            detail:
              app?.ram_bytes != null
                ? t("{value0} used by Servus processes", {
                    value0: formatBytes(app.ram_bytes),
                  })
                : t("Waiting for readings"),
          },
          {
            name: t("GPU memory"),
            value: ratio(app?.gpu_memory_bytes, data?.gpu.total_bytes),
            detail:
              app?.gpu_memory_bytes != null
                ? t("{value0} reported compute allocation", {
                    value0: formatBytes(app.gpu_memory_bytes),
                  })
                : t("Not reported by this driver"),
          },
        ]
      : [
          {
            name: "CPU",
            value: percent(data?.cpu_percent),
            detail: t("Processor activity"),
          },
          {
            name: "RAM",
            value: ratio(
              data ? data.ram_total - data.ram_available : undefined,
              data?.ram_total,
            ),
            detail: data
              ? t("{value0} / {value1}", {
                  value0: formatBytes(data.ram_total - data.ram_available),
                  value1: formatBytes(data.ram_total),
                })
              : t("System memory"),
          },
          {
            name: "GPU",
            value: percent(data?.gpu.percent),
            detail: data?.gpu.name || t("Graphics processor"),
          },
          {
            name: t("GPU memory"),
            value: ratio(data?.gpu.used_bytes, data?.gpu.total_bytes),
            detail: data?.gpu.total_bytes
              ? t("{value0} / {value1}", {
                  value0: formatBytes(data.gpu.used_bytes),
                  value1: formatBytes(data.gpu.total_bytes),
                })
              : t("Not reported by this device"),
          },
        ]
  ).map((item) => ({ ...item, value: available ? item.value : null }));
  const known = readings.flatMap((item) =>
    item.value === null ? [] : [item.value],
  );
  const load = known.length ? Math.max(...known) : null;
  const state = level(load);
  const busiest = readings.find(
    (item) => load !== null && item.value === load,
  )?.name;
  const display = load === null ? "—" : `${Math.round(load)}%`;
  return (
    <>
      <button
        className={`computer-load ${application ? "servus-load" : ""}`}
        data-level={state.tone}
        aria-label={t("{value0}: {value1}, {value2}. Show details", {
          value0: title,
          value1: display,
          value2: state.label,
        })}
        title={t("Live {value0}", { value0: title.toLowerCase() })}
        onClick={() => setOpen(true)}
      >
        <span className="computer-load-dial" aria-hidden="true">
          <svg viewBox="0 0 48 48">
            <circle className="load-track" cx="24" cy="24" r="20" />
            <circle className="load-outline" cx="24" cy="24" r="20" />
            <circle
              className="load-value"
              cx="24"
              cy="24"
              r="20"
              pathLength="100"
              strokeDasharray="100"
              strokeDashoffset={100 - (load ?? 0)}
            />
          </svg>
          <span>{display}</span>
        </span>
        <span className="computer-load-label">
          <strong>{title}</strong>
          <small>
            {application && available && app?.ram_bytes != null
              ? t("{value0} · CPU {value1}", {
                  value0: formatBytes(app.ram_bytes),
                  value1:
                    app.cpu_percent == null
                      ? "…"
                      : `${Math.round(app.cpu_percent)}%`,
                })
              : busiest
                ? t("{value0} · {value1}", {
                    value0: busiest,
                    value1: state.label,
                  })
                : t("Waiting for readings")}
          </small>
        </span>
      </button>
      {open && (
        <Modal title={title} onClose={() => setOpen(false)}>
          <p className="field-hint">
            {application
              ? t(
                  "Resources used by {value0}. The circle shows the largest measured share of your computer's capacity.",
                  {
                    value0:
                      app?.scope === "desktop"
                        ? t(
                            "the Servus desktop app, backend and their child processes",
                          )
                        : t(
                            "the Servus backend and its child processes, including model and dictation workers",
                          ),
                  },
                )
              : t(
                  "Live readings for your whole computer, including other apps. The circle shows the highest reading, so a busy resource is never hidden by an average.",
                )}
          </p>
          {!available && (
            <p role="status">
              {t("Live readings are unavailable. Reconnecting automatically.")}
            </p>
          )}
          <div className="load-readings">
            {readings.map((item) => (
              <div
                key={item.name}
                className="load-reading"
                data-level={level(item.value).tone}
              >
                <div>
                  <strong>{item.name}</strong>
                  <span>
                    {item.value === null
                      ? t("Unavailable")
                      : t("{value0}% · {value1}", {
                          value0: Math.round(item.value),
                          value1: level(item.value).label,
                        })}
                  </span>
                </div>
                <div
                  className="load-bar"
                  role={item.value === null ? undefined : "meter"}
                  aria-label={
                    item.value === null
                      ? undefined
                      : t("{value0} usage", { value0: item.name })
                  }
                  aria-valuemin={item.value === null ? undefined : 0}
                  aria-valuemax={item.value === null ? undefined : 100}
                  aria-valuenow={item.value ?? undefined}
                  aria-valuetext={
                    item.value === null
                      ? undefined
                      : `${Math.round(item.value)} percent`
                  }
                >
                  <span style={{ width: `${item.value ?? 0}%` }} />
                </div>
                <small>{item.detail}</small>
              </div>
            ))}
          </div>
          {application && (
            <>
              <p className="field-hint">
                {app?.process_count ?? 0}
                {t(" processes · I/O read")}{" "}
                {formatBytes(app?.read_bytes_per_second ?? undefined, "—")}/s ·
                write{" "}
                {formatBytes(app?.write_bytes_per_second ?? undefined, "—")}/s
                {app?.partial ? t(" · Some processes could not be read") : ""}
              </p>
              <p className="field-hint">
                {t(
                  "RAM is the sum of process working sets; shared pages can be counted more than once.",
                )}{" "}
                {app?.scope !== "desktop" &&
                  t("Your web browser is not included. ")}
                {t(
                  "Container engine processes are excluded. GPU activity cannot reliably be assigned to Servus; compute memory is shown only when the driver reports it.",
                )}
              </p>
            </>
          )}
          <div className="load-legend" aria-label={t("Load color thresholds")}>
            {[
              { tone: "good", text: t("Low"), range: "< 50%" },
              { tone: "moderate", text: t("Moderate"), range: "50–74%" },
              { tone: "high", text: t("High"), range: "75–89%" },
              { tone: "critical", text: t("Very high"), range: "90–100%" },
            ].map((item) => (
              <span key={item.tone} data-level={item.tone}>
                <i aria-hidden="true" />
                {item.text} · <bdi>{item.range}</bdi>
              </span>
            ))}
          </div>
          <p className="field-hint">
            {t(
              "High usage shows pressure on a resource, not damage or a benchmark score. GPU readings depend on driver support. Updates every 2.5 seconds while Servus is visible.",
            )}
          </p>
        </Modal>
      )}
    </>
  );
}
