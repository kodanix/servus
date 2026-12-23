import { isLive, share, type LiveHardware } from "../../shared/api/hardware";
import { useHardware } from "../../shared/api/resources";
import { number, t } from "../../shared/i18n";
import { Ring } from "../../shared/ui/Ring";

type Reading = { name: string; value: number | null | undefined };

/** The reading closest to its limit. An average would hide that one part is full. */
function highest(readings: Reading[]) {
  let top: { name: string; value: number } | null = null;
  for (const { name, value } of readings)
    if (value != null && (!top || value > top.value)) top = { name, value };
  return top;
}

function usage(data: LiveHardware) {
  const { app, gpu } = data;
  // The two processor readings are taken a moment apart, and memory that Servus processes share
  // is counted more than once. The computer is never less busy than Servus alone.
  const processor = Math.max(data.cpu_percent, app?.cpu_percent ?? 0);
  const memory = data.ram_total - data.ram_available;
  return {
    servus: highest([
      { name: t("Processor"), value: app?.cpu_percent },
      {
        name: t("Working memory"),
        value: share(
          app?.ram_bytes && Math.min(app.ram_bytes, memory),
          data.ram_total,
        ),
      },
      {
        name: t("Graphics memory"),
        value: share(app?.gpu_memory_bytes, gpu.total_bytes),
      },
    ]),
    computer: highest([
      { name: t("Processor"), value: processor },
      {
        name: t("Working memory"),
        value: share(memory, data.ram_total),
      },
      { name: t("Graphics card"), value: gpu.percent },
      {
        name: t("Graphics memory"),
        value: share(gpu.used_bytes, gpu.total_bytes),
      },
    ]),
  };
}

/** Two small meters in the menu: what Servus uses, and how busy the whole computer is. */
export function UsageRings({
  connected,
  onOpen,
}: {
  connected: boolean;
  onOpen: () => void;
}) {
  const { data, error } = useHardware();
  const now = connected && !error && isLive(data) ? usage(data) : null;
  const rings = [
    {
      id: "servus",
      title: t("Servus"),
      hint: t("How much of your computer Servus uses"),
      top: now?.servus,
    },
    {
      id: "computer",
      title: t("This computer"),
      hint: t("How busy your whole computer is"),
      top: now?.computer,
    },
  ];
  return (
    <div className="usage-rings">
      {rings.map(({ id, title, hint, top }) => {
        const value = top?.value ?? null;
        const reading = top
          ? `${hint}: ${number(top.value / 100, { style: "percent" })}, ${top.name}`
          : `${hint}: ${t("No reading right now")}`;
        return (
          <button
            key={id}
            title={reading}
            aria-label={reading}
            onClick={onOpen}
          >
            <Ring value={value} />
            <span>{title}</span>
          </button>
        );
      })}
    </div>
  );
}
