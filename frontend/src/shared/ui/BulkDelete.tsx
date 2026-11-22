import { t } from "../i18n";
import { LoaderCircle, Trash2 } from "lucide-react";
import { useState } from "react";
import { Modal } from "./Modal";

export function BulkDelete({
  kind,
  items,
  busy,
  ready = true,
  error,
  note,
  onClose,
  onDelete,
}: {
  kind: "projects" | "images";
  items: { id: string; name: string; detail?: string }[];
  busy: boolean;
  ready?: boolean;
  error: string;
  note?: string;
  onClose: () => void;
  onDelete: () => void;
}) {
  const [confirmation, setConfirmation] = useState("");
  const required = `DELETE ${items.length}`;
  return (
    <Modal
      title={
        kind === "projects"
          ? t("Permanently delete the selected projects ({count})?", {
              count: items.length,
            })
          : t("Permanently delete the selected images ({count})?", {
              count: items.length,
            })
      }
      onClose={busy ? () => {} : onClose}
    >
      <form
        className="bulk-delete"
        onSubmit={(event) => {
          event.preventDefault();
          if (ready && confirmation === required && !busy) onDelete();
        }}
      >
        <p>
          {kind === "projects"
            ? t(
                "Every file in the selected project folders will be permanently removed, including images, datasets, runs and saved settings. Registered models are kept in the shared library.",
              )
            : t(
                "The selected image files and their settings files will be permanently removed from this project.",
              )}{" "}
          {t("This cannot be undone.")}
        </p>
        <ul className="bulk-review-list">
          {items.map((item) => (
            <li key={item.id}>
              <strong>{item.name}</strong>
              {item.detail && <small>{item.detail}</small>}
            </li>
          ))}
        </ul>
        {note && <p className="field-hint">{note}</p>}
        {!ready && !error && (
          <p role="status">{t("Checking the selected project folders…")}</p>
        )}
        {error && (
          <p className="error-inline" role="alert">
            {error}
          </p>
        )}
        <label>
          {t("Type {confirmation} to confirm", { confirmation: required })}
          <input
            aria-label={t("Bulk deletion confirmation")}
            autoComplete="off"
            disabled={busy || !ready}
            value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)}
          />
        </label>
        <div className="modal-actions">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={onClose}
          >
            {kind === "projects" ? t("Keep projects") : t("Keep images")}
          </button>
          <button
            className="button danger"
            disabled={busy || !ready || confirmation !== required}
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
