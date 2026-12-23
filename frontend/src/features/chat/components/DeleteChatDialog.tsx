import { useEffect, useState } from "react";
import { api } from "../../../shared/api/client";
import { t } from "../../../shared/i18n";
import { ConfirmDialog } from "../../../shared/ui/ConfirmDialog";

type Preview = { files: number; pictures: number };

/** Asks once. What was made in the chat goes with it unless the person keeps it. */
export function DeleteChatDialog({
  chat,
  onClose,
  onDelete,
}: {
  chat: { id: string; title: string };
  onClose: () => void;
  onDelete: (request: {
    confirmation: string;
    files: boolean;
  }) => Promise<unknown>;
}) {
  const [count, setCount] = useState<number | null>(null);
  const [files, setFiles] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    void api<Preview>(
      `/text/chats/${chat.id}/deletion`,
      undefined,
      undefined,
      controller.signal,
    )
      .then((preview) => setCount(preview.files + preview.pictures))
      // Deleting reports the same problem, at the moment it matters.
      .catch(() => {
        if (!controller.signal.aborted) setCount(0);
      });
    return () => controller.abort();
  }, [chat.id]);
  return (
    <ConfirmDialog
      title={t("Delete this chat?")}
      action={t("Delete chat")}
      ready={count !== null}
      onClose={onClose}
      onConfirm={() =>
        onDelete({ confirmation: chat.title, files: files && !!count })
      }
    >
      <p>
        {t("“{name}” and its messages will be gone for good.", {
          name: chat.title,
        })}
      </p>
      {!!count && (
        <label className="confirm-choice">
          <input
            type="checkbox"
            checked={files}
            onChange={(event) => setFiles(event.target.checked)}
          />
          {t("Also delete its files and pictures ({count})", { count })}
        </label>
      )}
    </ConfirmDialog>
  );
}
