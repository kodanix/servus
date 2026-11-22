import { t } from "../../shared/i18n";
import { useState } from "react";
import { errorMessage } from "../../shared/api/client";
import { Select } from "../../shared/ui/Select";
import { useDictationPreference } from "./state";
import { useMicrophones } from "./microphones";
import "./dictation.css";

export function DictationSettings() {
  const { pinned, setPinned, deviceId, setDeviceId } = useDictationPreference();
  const microphones = useMicrophones(pinned);
  const [error, setError] = useState("");
  const missingDevice =
    deviceId && !microphones.devices.some((item) => item.deviceId === deviceId);
  function save(change: () => void) {
    try {
      change();
      setError("");
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }
  return (
    <section
      className="app-settings-section"
      data-settings-section="Microphone"
      aria-label={t("Microphone")}
    >
      <label className="dictation-preference">
        <input
          type="checkbox"
          checked={pinned}
          onChange={(event) => save(() => setPinned(event.target.checked))}
        />
        <span>{t("Enable microphone")}</span>
      </label>
      {pinned && (
        <div className="app-settings-row microphone-device">
          <label htmlFor="microphone-device">{t("Microphone device")}</label>
          <Select
            id="microphone-device"
            aria-label={t("Microphone device")}
            value={deviceId}
            onValueChange={(value) => save(() => setDeviceId(value))}
            onOpenChange={(open) => {
              if (open) void microphones.refresh(true);
            }}
          >
            <option value="">{t("System default")}</option>
            {microphones.devices.map((item, index) => (
              <option key={item.deviceId} value={item.deviceId}>
                {item.label || t("Microphone {value0}", { value0: index + 1 })}
              </option>
            ))}
            {missingDevice && (
              <option value={deviceId} disabled>
                {t("Unavailable")}
              </option>
            )}
          </Select>
        </div>
      )}
      {pinned && microphones.requesting && (
        <span className="field-hint" role="status">
          {t("Allow microphone access")}
        </span>
      )}
      {(error || (pinned && microphones.error)) && (
        <p className="error-inline" role="alert">
          {error || microphones.error}
        </p>
      )}
    </section>
  );
}
