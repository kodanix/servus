import { t } from "../../../shared/i18n";
import { MessageSquare, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { api } from "../../../shared/api/client";
import { useAsyncAction } from "../../../shared/hooks/useAsyncAction";
import { Modal } from "../../../shared/ui/Modal";
import { Select } from "../../../shared/ui/Select";
import { chatModelsFor, type Model, type Skill } from "../types";

export function TrySkill({
  skill,
  models,
  onClose,
  onConfigure,
  onChat,
}: {
  skill: Skill;
  models: Model[];
  onClose: () => void;
  onConfigure: () => void;
  onChat: (chatId: string, modelId: string) => void;
}) {
  const available = chatModelsFor(skill, models);
  const [modelId, setModelId] = useState(available[0]?.id || "");
  const { busy, error, perform } = useAsyncAction();
  const ready =
    skill.enabled && available.some((model) => model.id === modelId);
  return (
    <Modal
      title={t("Try {value0}", { value0: skill.name })}
      onClose={busy ? () => {} : onClose}
    >
      <form
        className="form-stack try-skill-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!ready || busy || !skill.id) return;
          void perform(async () => {
            const chat = await api<{ id: string }>("/text/chats", {
              title: `Try ${skill.name}`.slice(0, 100),
              model_id: modelId,
              skill_ids: [skill.id],
              // A trial shows what the skill's instructions do on their own.
              assistant_enabled: false,
            });
            onChat(chat.id, modelId);
          });
        }}
      >
        <p className="muted">
          {t(
            "Open a fresh conversation with this skill selected. Send a message to see its instructions in use.",
          )}
        </p>
        <label>
          {t("Chat model")}
          <Select
            aria-label={t("Model for skill trial")}
            value={modelId}
            onValueChange={setModelId}
            disabled={busy || !available.length}
          >
            {!available.length && (
              <option value="">{t("Assign a chat model first")}</option>
            )}
            {available.map((model) => (
              <option key={model.id} value={model.id}>
                {model.name}
              </option>
            ))}
          </Select>
        </label>
        <p className="field-hint">
          {t(
            "Only models assigned to this skill appear here. Chat tools start off.",
          )}
        </p>
        <button
          type="button"
          className="text-button"
          disabled={busy}
          onClick={onConfigure}
        >
          {t("Assign another model or edit instructions")}
        </button>
        {!skill.enabled && (
          <p role="status" className="field-hint">
            {t(
              "This skill is switched off. Enable it in Configure skill first.",
            )}
          </p>
        )}
        {error && (
          <p role="alert" className="error-inline">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={onClose}
          >
            {t("Cancel")}
          </button>
          <button className="button primary" disabled={busy || !ready}>
            {busy ? (
              <LoaderCircle className="spin" size={16} />
            ) : (
              <MessageSquare size={16} />
            )}
            {t("Open chat")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
