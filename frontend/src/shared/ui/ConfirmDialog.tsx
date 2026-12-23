import { LoaderCircle } from "lucide-react";
import { useState, type ReactNode } from "react";
import { errorMessage } from "../api/client";
import { t } from "../i18n";
import { Modal } from "./Modal";

/** Asks once, in plain words, before something that cannot be undone. */
export function ConfirmDialog({
  title,
  children,
  action,
  onConfirm,
  onClose,
}: {
  title: string;
  children: ReactNode;
  /** The words on the button, such as "Delete chat". */
  action: string;
  onConfirm: () => Promise<unknown>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal title={title} onClose={busy ? () => {} : onClose}>
      <div className="confirm-text">{children}</div>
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
        <button
          type="button"
          className="button danger"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              await onConfirm();
              onClose();
            } catch (e) {
              setError(errorMessage(e));
              setBusy(false);
            }
          }}
        >
          {busy && <LoaderCircle size={16} className="spin" />}
          {action}
        </button>
      </div>
    </Modal>
  );
}
