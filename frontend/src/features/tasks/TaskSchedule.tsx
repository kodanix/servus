import { t } from "../../shared/i18n";
import { Select } from "../../shared/ui/Select";
import { SwitchRow } from "../../shared/ui/SettingRow";
import type { TaskDefinition } from "./types";

type Schedule = TaskDefinition["schedule"];

/** Off, or one plain rule for when the task starts by itself. */
export function TaskSchedule({
  value,
  hasFolder,
  onChange,
}: {
  value: Schedule;
  /** A folder can only be watched when the task reads one. */
  hasFolder: boolean;
  onChange: (changes: Partial<Schedule>) => void;
}) {
  return (
    <section className="task-schedule">
      <SwitchRow
        title={t("Do this by itself")}
        text={t("Runs on time while Servus is open.")}
        checked={value.enabled}
        onChange={(enabled) => onChange({ enabled })}
      />
      {value.enabled && (
        <div className="task-fields">
          <label>
            {t("When")}
            <Select
              value={value.mode}
              onValueChange={(mode) =>
                onChange({ mode: mode as Schedule["mode"] })
              }
            >
              <option value="daily">{t("Every day")}</option>
              <option value="interval">{t("Again and again")}</option>
              <option value="watch" disabled={!hasFolder}>
                {t("When a file in the folder changes")}
              </option>
            </Select>
          </label>
          {value.mode === "daily" && (
            <label>
              {t("At")}
              <input
                type="time"
                value={value.local_time}
                onChange={(event) =>
                  onChange({ local_time: event.target.value })
                }
              />
            </label>
          )}
          {value.mode === "interval" && (
            <label>
              {t("Minutes between")}
              <input
                type="number"
                min={1}
                max={10080}
                value={value.interval_minutes}
                onChange={(event) =>
                  onChange({ interval_minutes: Number(event.target.value) })
                }
              />
            </label>
          )}
        </div>
      )}
    </section>
  );
}
