import { t } from "../../../shared/i18n";
import { LoaderCircle, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../../shared/api/client";
import { Modal } from "../../../shared/ui/Modal";
import type { Chat } from "../types";

type Preview = {
  messages: number;
  attachments: number;
  tasks: number;
  referencing_chats: number;
};

export function DeleteChatDialog({
  chat,
  onClose,
  onDelete,
}: {
  chat: Chat;
  onClose: () => void;
  onDelete: (confirmation: string) => Promise<void>;
}) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void api<Preview>(
      `/text/chats/${chat.id}/deletion`,
      undefined,
      undefined,
      controller.signal,
    )
      .then(setPreview)
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [chat.id]);
  return (
    <Modal
      title={t("Delete chat permanently?")}
      onClose={busy ? () => {} : onClose}
    >
      <form
        className="bulk-delete"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!preview || busy || confirmation !== chat.title) return;
          setBusy(true);
          setError("");
          try {
            await onDelete(confirmation);
          } catch (e) {
            setError(
              e instanceof Error ? e.message : t("Could not delete the chat."),
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        <p>
          {t(
            "Permanently delete “{name}”, its messages, attached screenshots and saved task history? This cannot be undone.",
            { name: chat.title },
          )}
        </p>
        <p className="field-hint">
          {t(
            "Models, project files, independent copies and exported backups are kept. Other chats will no longer be able to use this chat as a reference. Information already copied into another conversation stays there.",
          )}
        </p>
        {preview ? (
          <p>
            {t(
              "Messages: {messages} · Screenshots: {screenshots} · Tasks: {tasks}",
              {
                messages: preview.messages,
                screenshots: preview.attachments,
                tasks: preview.tasks,
              },
            )}
          </p>
        ) : (
          !error && <p role="status">{t("Checking this chat…")}</p>
        )}
        {error && (
          <p className="error-inline" role="alert">
            {error}
          </p>
        )}
        <label>
          {t("Type ")}
          <strong>{chat.title}</strong>
          {t(" to confirm")}
          <input
            aria-label={t("Chat deletion confirmation")}
            autoComplete="off"
            value={confirmation}
            disabled={busy || !preview}
            onChange={(event) => setConfirmation(event.target.value)}
          />
        </label>
        <div className="modal-actions">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={onClose}
          >
            {t("Keep chat")}
          </button>
          <button
            className="button danger"
            disabled={busy || !preview || confirmation !== chat.title}
          >
            {busy ? (
              <LoaderCircle size={16} className="spin" />
            ) : (
              <Trash2 size={16} />
            )}
            {t("Delete permanently")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
