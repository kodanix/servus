import { t } from "../../shared/i18n";
import { useState } from "react";
import { errorMessage } from "../../shared/api/client";
import { SettingRow, SwitchRow } from "../../shared/ui/SettingRow";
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
    <>
      <SwitchRow
        title={t("Speak instead of typing")}
        text={t(
          "Adds a microphone to the message box. Your voice is turned into text on this computer.",
        )}
        checked={pinned}
        onChange={(on) => save(() => setPinned(on))}
      />
      {pinned && (
        <SettingRow title={t("Microphone")}>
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
        </SettingRow>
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
    </>
  );
}
