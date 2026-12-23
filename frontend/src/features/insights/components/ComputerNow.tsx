import { useHardware } from "../../../shared/api/resources";
import { number, t } from "../../../shared/i18n";
import { formatBytes } from "../../../shared/lib/format";

const share = (used?: number | null, total?: number) =>
  used != null && total
    ? Math.min(100, Math.max(0, (used / total) * 100))
    : null;

/** How busy the computer is right now: one round meter for each part that can run full. */
export function ComputerNow() {
  const { data, error } = useHardware();
  const live = !error && !!data && Date.now() / 1000 - data.timestamp < 15;
  const ram = data && data.ram_total - data.ram_available;
  const disk = data && data.disk_total - data.disk_free;
  const of = (used: number, total: number) =>
    t("{value0} of {value1}", {
      value0: formatBytes(used),
      value1: formatBytes(total),
    });
  const meters = [
    {
      name: t("Processor"),
      value: data?.cpu_percent ?? null,
      detail: t("Thinks and calculates"),
    },
    {
      name: t("Working memory"),
      value: share(ram, data?.ram_total),
      detail: data ? of(ram!, data.ram_total) : "",
    },
    ...(data?.gpu.total_bytes
      ? [
          {
            name: t("Graphics memory"),
            value: share(data.gpu.used_bytes, data.gpu.total_bytes),
            detail: of(data.gpu.used_bytes, data.gpu.total_bytes),
          },
        ]
      : []),
    {
      name: t("Disk space"),
      value: share(disk, data?.disk_total),
      detail: data
        ? t("{value0} free", { value0: formatBytes(data.disk_free) })
        : "",
    },
  ];
  return (
    <section className="meters" aria-label={t("This computer now")}>
      {meters.map((meter) => {
        const value = live && meter.value !== null ? meter.value : null;
        const tone =
          value === null
            ? "off"
            : value >= 90
              ? "full"
              : value >= 75
                ? "busy"
                : "fine";
        return (
          <div className="meter" key={meter.name} data-tone={tone}>
            <svg
              viewBox="0 0 48 48"
              role={value === null ? undefined : "meter"}
              aria-label={meter.name}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={value === null ? undefined : Math.round(value)}
            >
              <circle cx="24" cy="24" r="20" />
              <circle
                className="meter-value"
                cx="24"
                cy="24"
                r="20"
                pathLength="100"
                strokeDasharray="100"
                strokeDashoffset={100 - (value ?? 0)}
              />
              <text
                x="24"
                y="24"
                textAnchor="middle"
                dominantBaseline="central"
              >
                {value === null
                  ? "–"
                  : number(value / 100, { style: "percent" })}
              </text>
            </svg>
            <span>
              <strong>{meter.name}</strong>
              <small>{live ? meter.detail : t("No reading right now")}</small>
            </span>
          </div>
        );
      })}
    </section>
  );
}
