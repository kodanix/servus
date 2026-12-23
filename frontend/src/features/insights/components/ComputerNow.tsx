import { isLive, share } from "../../../shared/api/hardware";
import { useHardware } from "../../../shared/api/resources";
import { t } from "../../../shared/i18n";
import { formatBytes } from "../../../shared/lib/format";
import { Ring } from "../../../shared/ui/Ring";

/** How busy the computer is right now: one round meter for each part that can run full. */
export function ComputerNow() {
  const { data, error } = useHardware();
  const live = !error && isLive(data);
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
        return (
          <div className="meter" key={meter.name}>
            <Ring value={value} label={meter.name} />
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
