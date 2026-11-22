import { t } from "../../../shared/i18n";
import { useState } from "react";
import { errorMessage } from "../../../shared/api/client";
import type { Chat } from "../types";

export function AssistantRunSettings({
  chat,
  disabled,
  onSave,
}: {
  chat: Chat;
  disabled: boolean;
  onSave: (patch: Partial<Chat>) => Promise<void>;
}) {
  const [steps, setSteps] = useState(chat.assistant_max_steps ?? 32);
  const [minutes, setMinutes] = useState(
    (chat.assistant_max_seconds ?? 1800) / 60,
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  return (
    <details className="chat-run-limits">
      <summary>{t("Run limits")}</summary>
      <p className="field-hint">
        {t("Each reply can take up to ")}
        {steps}
        {t(" decisions and ")}
        {minutes}
        {t(
          " minutes. One extra response summarizes results without running tools. These limits are separate from context size.",
        )}
      </p>
      <form
        className="chat-settings-form"
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy || disabled) return;
          setBusy(true);
          setMessage("");
          try {
            await onSave({
              assistant_max_steps: steps,
              assistant_max_seconds: Math.round(minutes * 60),
            });
            setMessage(t("Run limits saved for future replies."));
          } catch (error) {
            setMessage(errorMessage(error));
          } finally {
            setBusy(false);
          }
        }}
      >
        <fieldset className="chat-settings-fields" disabled={disabled || busy}>
          <div className="text-settings-grid">
            <label>
              {t("Steps per reply")}
              <input
                aria-label={t("Steps per reply")}
                type="number"
                min={1}
                max={128}
                step={1}
                required
                value={steps}
                onChange={(event) => setSteps(Number(event.target.value))}
              />
            </label>
            <label>
              {t("Minutes per reply")}
              <input
                aria-label={t("Minutes per reply")}
                type="number"
                min={1}
                max={240}
                step={1}
                required
                value={minutes}
                onChange={(event) => setMinutes(Number(event.target.value))}
              />
            </label>
          </div>
          <p className="field-hint">
            {t(
              "Default: 32 steps and 30 minutes. Larger budgets allow longer work and may increase API costs. Stop remains available while the assistant runs.",
            )}
          </p>
          <button className="button secondary" type="submit">
            {busy ? t("Saving…") : t("Save run limits")}
          </button>
        </fieldset>
        {message && (
          <p className="field-hint" role="status">
            {message}
          </p>
        )}
      </form>
    </details>
  );
}
