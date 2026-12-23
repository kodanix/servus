import { t } from "../../../shared/i18n";
import { useState } from "react";
import { Modal } from "../../../shared/ui/Modal";
import type { Chat, ChatSummary } from "../types";

export function RenameChatDialog({
  chat,
  onSave,
  onClose,
}: {
  chat: Pick<ChatSummary, "title">;
  onSave: (patch: Partial<Chat>) => Promise<void>;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(chat.title);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal title={t("Rename conversation")} onClose={busy ? () => {} : onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy || !title.trim()) return;
          setBusy(true);
          setError("");
          try {
            await onSave({ title: title.trim() });
            onClose();
          } catch (e) {
            setError(
              e instanceof Error ? e.message : t("Could not rename chat."),
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          {t("Conversation name")}
          <input
            aria-label={t("Conversation name")}
            value={title}
            maxLength={100}
            required
            disabled={busy}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        {error && (
          <p className="error-inline" role="alert">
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
          <button className="button primary" disabled={busy || !title.trim()}>
            {t("Save name")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
