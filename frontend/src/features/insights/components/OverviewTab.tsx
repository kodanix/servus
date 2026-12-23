import { api } from "../../../shared/api/client";
import { number, t } from "../../../shared/i18n";
import { formatBytes } from "../../../shared/lib/format";
import { SwitchRow } from "../../../shared/ui/SettingRow";
import { Bars, Timeline } from "../Charts";
import type { InsightsPageController } from "../useInsightsController";
import { ComputerNow } from "./ComputerNow";
import { friendlyModelName } from "../../../shared/lib/modelNames";

type Props = Pick<
  InsightsPageController,
  | "usage"
  | "hardware"
  | "setHardware"
  | "busy"
  | "savingPreferences"
  | "refresh"
  | "run"
>;

export function OverviewTab({
  usage,
  hardware,
  setHardware,
  busy,
  savingPreferences,
  refresh,
  run,
}: Props) {
  const made = [
    [t("Answers"), usage?.replies],
    [t("Pictures"), usage?.images],
    [t("Chats"), usage?.chats],
  ] as const;
  const facts = hardware
    ? [
        [t("Processor"), hardware.cpu_name],
        [t("Working memory"), formatBytes(hardware.ram_total)],
        [t("Graphics card"), hardware.gpu.name],
        ...(hardware.gpu.total_bytes
          ? [[t("Graphics memory"), formatBytes(hardware.gpu.total_bytes)]]
          : []),
      ]
    : [];
  function warn(enabled: boolean) {
    if (!hardware) return;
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
  }
  return (
    <>
      <ComputerNow />
      <div className="insight-grid">
        <section className="insight-panel">
          <h2>{t("What you made")}</h2>
          <dl className="made-counts">
            {made.map(([name, count]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{number(count || 0)}</dd>
              </div>
            ))}
          </dl>
          <Timeline
            label={t("Answers and pictures per day")}
            data={(usage?.daily || []).map((day) => ({
              date: day.date,
              value: day.images + day.replies,
            }))}
          />
        </section>
        <section className="insight-panel">
          <h2>{t("Models you use")}</h2>
          <Bars
            data={(usage?.models || []).slice(0, 6).map((model) => ({
              name: friendlyModelName(model.name),
              value: model.images + model.replies,
            }))}
          />
        </section>
        <section className="insight-panel insight-wide">
          <h2>{t("This computer")}</h2>
          <dl className="computer-facts">
            {facts.map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          {hardware && (
            <SwitchRow
              title={t("Warn me when a model may be too big")}
              checked={hardware.warnings_enabled}
              disabled={busy}
              onChange={warn}
            />
          )}
        </section>
      </div>
    </>
  );
}
