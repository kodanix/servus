import { getLocale, t } from "../../shared/i18n";

import { useId, useState } from "react";
import { formatBytes as bytes } from "../../shared/lib/format";

export const palette = [
  "var(--blue)",
  "var(--violet)",
  "var(--green)",
  "var(--amber)",
  "var(--orange)",
  "var(--cyan)",
  "var(--muted)",
];

function formatShare(value: number, total: number) {
  const share = total > 0 ? (value / total) * 100 : 0;
  return (
    (share > 0 && share < 0.1
      ? "<" + (0.1).toLocaleString(getLocale())
      : share.toLocaleString(getLocale(), { maximumFractionDigits: 1 })) + "%"
  );
}

export function Bars({
  data,
  format = (n: number) => n.toLocaleString(getLocale()),
}: {
  data: { name: string; value: number }[];
  format?: (n: number) => string;
}) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="insight-bars">
      {data.length ? (
        data.map((d, i) => (
          <div
            className="insight-bar"
            key={d.name}
            title={d.name + ": " + format(d.value)}
          >
            <div>
              <span>{d.name}</span>
              <strong>{format(d.value)}</strong>
            </div>
            <div className="bar-track">
              <span
                style={{
                  width: (d.value / max) * 100 + "%",
                  background: palette[i % palette.length],
                }}
              />
            </div>
          </div>
        ))
      ) : (
        <p className="muted">{t("No recorded activity yet.")}</p>
      )}
    </div>
  );
}

export function Timeline({
  data,
  label,
  format = (n: number) => n.toLocaleString(getLocale()),
  allowColumns = false,
}: {
  data: { date: string; value: number }[];
  label: string;
  format?: (n: number) => string;
  allowColumns?: boolean;
}) {
  const [selected, select] = useState<number | null>(null);
  const [view, setView] = useState<"line" | "columns">("line");
  const id = useId().replaceAll(":", "");
  if (!data.length)
    return (
      <p className="muted">
        {t("No recorded ")}
        {label}
        {t(" yet.")}
      </p>
    );
  const max = Math.max(1, ...data.map((d) => d.value));
  const index = Math.min(selected ?? data.length - 1, data.length - 1);
  const current = data[index];
  const x = (i: number) => 55 + (i / Math.max(data.length - 1, 1)) * 625;
  const y = (value: number) => 150 - (value / max) * 120;
  const line = data.map((d, i) => `${x(i)},${y(d.value)}`).join(" ");
  return (
    <div className="timeline-chart">
      {allowColumns && (
        <div
          className="chart-view"
          role="group"
          aria-label={t("{value0} chart style", { value0: label })}
        >
          <button
            aria-pressed={view === "line"}
            onClick={() => setView("line")}
          >
            {t("Line chart")}
          </button>
          <button
            aria-pressed={view === "columns"}
            onClick={() => setView("columns")}
          >
            {t("Column chart")}
          </button>
        </div>
      )}
      <div className="chart-readout">
        <span>{current.date}</span>
        <strong>
          {format(current.value)} {label === "storage" ? "" : label}
        </strong>
      </div>
      <svg
        viewBox="0 0 700 175"
        role="img"
        aria-label={t(
          "{value0} over {value1} recorded dates. Use the slider or view the data below.",
          { value0: label, value1: data.length },
        )}
        onPointerMove={(event) => {
          const bounds = event.currentTarget.getBoundingClientRect();
          select(
            Math.max(
              0,
              Math.min(
                data.length - 1,
                Math.round(
                  ((((event.clientX - bounds.left) / bounds.width) * 700 - 55) /
                    625) *
                    (data.length - 1),
                ),
              ),
            ),
          );
        }}
      >
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="var(--accent)" stopOpacity=".14" />
            <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((fraction) => (
          <g key={fraction}>
            <line
              x1="55"
              x2="680"
              y1={y(max * fraction)}
              y2={y(max * fraction)}
              stroke="var(--line)"
              strokeDasharray="4 6"
            />
            <text
              x="44"
              y={y(max * fraction) + 4}
              textAnchor="end"
              className="chart-scale"
            >
              {format(max * fraction)}
            </text>
          </g>
        ))}
        {view === "line" && data.length > 1 && (
          <polygon points={`55,150 ${line} 680,150`} fill={`url(#${id})`} />
        )}
        {view === "line" ? (
          <polyline
            className="chart-line"
            pathLength="1"
            points={line}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="2.5"
          />
        ) : (
          <g className="chart-columns" key="columns">
            {data.map((d, i) => (
              <rect
                key={d.date}
                x={x(i) - Math.min(8, 260 / data.length)}
                y={y(d.value)}
                width={Math.min(16, 520 / data.length)}
                height={150 - y(d.value)}
                rx="2"
                fill="var(--accent)"
                opacity={index === i ? 1 : 0.65}
              >
                <title>
                  {d.date}: {format(d.value)} {label}
                </title>
              </rect>
            ))}
          </g>
        )}
        {data.map((d, i) => (
          <circle
            key={i}
            cx={x(i)}
            cy={y(d.value)}
            r={view === "columns" ? 0 : index === i ? 5 : 2.5}
            fill="var(--accent)"
          >
            <title>
              {d.date}: {format(d.value)} {label}
            </title>
          </circle>
        ))}
      </svg>
      {data.length > 1 && (
        <input
          type="range"
          min="0"
          max={data.length - 1}
          value={index}
          onChange={(event) => select(Number(event.target.value))}
          aria-label={t("Explore {value0}", { value0: label })}
          aria-valuetext={`${current.date}: ${format(current.value)} ${label}`}
        />
      )}
      <div className="chart-range">
        <span>{data[0].date}</span>
        <span>{data.at(-1)?.date}</span>
      </div>
      <details className="chart-data">
        <summary>{t("View data")}</summary>
        <div>
          <table aria-label={t("{value0} data", { value0: label })}>
            <thead>
              <tr>
                <th scope="col">{t("Date")}</th>
                <th scope="col">{label}</th>
              </tr>
            </thead>
            <tbody>
              {data.map((d, i) => (
                <tr key={i}>
                  <td>{d.date}</td>
                  <td>{format(d.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

export function OutcomeDistribution({
  data,
}: {
  data: Record<string, number>;
}) {
  const items = Object.entries(data).sort(([a], [b]) => a.localeCompare(b));
  const total = items.reduce((sum, [, value]) => sum + value, 0);
  const tones: Record<string, string> = {
    completed: "var(--green)",
    failed: "var(--orange)",
    cancelled: "var(--muted)",
    running: "var(--blue)",
    queued: "var(--cyan)",
  };
  if (!total) return <p className="muted">{t("No recorded jobs yet.")}</p>;
  return (
    <div className="outcome-chart">
      <p>
        <strong>{total.toLocaleString(getLocale())}</strong>
        {t(" recorded jobs")}
      </p>
      <div
        className="outcome-track"
        role="img"
        aria-label={t("Job outcomes: {value0}", {
          value0: items.map(([name, value]) => `${name} ${value}`).join(", "),
        })}
      >
        {items.map(([name, value]) => (
          <span
            key={name}
            style={{
              width: `${(value / total) * 100}%`,
              background: tones[name] || "var(--violet)",
            }}
            title={t("{value0}: {value1}", { value0: name, value1: value })}
          />
        ))}
      </div>
      <dl className="outcome-legend">
        {items.map(([name, value]) => (
          <div key={name}>
            <dt>
              <span
                className="legend-dot"
                style={{ background: tones[name] || "var(--violet)" }}
              />
              {name.replaceAll("_", " ")}
            </dt>
            <dd>
              <strong>{value.toLocaleString(getLocale())}</strong>
              <span>{formatShare(value, total)}</span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function Ring({ items }: { items: { name: string; value: number }[] }) {
  const total = items.reduce((a, b) => a + b.value, 0);
  const sorted = [...items].sort((a, b) => b.value - a.value);
  const shown =
    sorted.length > 6
      ? [
          ...sorted.slice(0, 5),
          {
            name: `Other files (${sorted.length - 5} categories)`,
            value: sorted.slice(5).reduce((sum, item) => sum + item.value, 0),
          },
        ]
      : sorted;
  let offset = 0;
  const gradient = shown
    .map((item, i) => {
      const start = offset;
      offset += (item.value / Math.max(total, 1)) * 100;
      return palette[i % palette.length] + " " + start + "% " + offset + "%";
    })
    .join(",");
  return (
    <div className="storage-ring-layout">
      <div
        className="storage-ring"
        style={{
          background: total
            ? "conic-gradient(" + gradient + ")"
            : "var(--line)",
        }}
        role="img"
        aria-label={t("Storage distribution: {value0}", {
          value0: bytes(total),
        })}
      >
        <div>
          <strong>{bytes(total)}</strong>
          <span>{t("unique files")}</span>
        </div>
      </div>
      <div className="ring-legend">
        {shown.map((item, i) => (
          <div key={item.name}>
            <span
              className="legend-dot"
              style={{ background: palette[i % palette.length] }}
            />
            <span>{item.name}</span>
            <strong>
              {bytes(item.value)}
              <small>{formatShare(item.value, total)}</small>
            </strong>
          </div>
        ))}
      </div>
    </div>
  );
}
