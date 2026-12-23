import { useState } from "react";
import { api, errorMessage } from "../../../shared/api/client";
import type { Model } from "../../../shared/api/types";
import { t } from "../../../shared/i18n";
import { Modal } from "../../../shared/ui/Modal";

/** The person's own labels and collections for one picture model. */
export function OrganizeModel({
  model,
  onClose,
  onSaved,
}: {
  model: Model;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [customLabels, setCustomLabels] = useState(
    (model.custom_labels || []).join(", "),
  );
  const [collections, setCollections] = useState(
    (model.collections || []).join(", "),
  );
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState("");
  return (
    <Modal
      title={t("Organize {value0}", { value0: model.name })}
      onClose={() => !saving && onClose()}
    >
      <form
        className="organization-form"
        onSubmit={(event) => {
          event.preventDefault();
          setSaving(true);
          setEditError("");
          const split = (s: string) =>
            s
              .split(",")
              .map((v) => v.trim())
              .filter(Boolean);
          void api(
            `/models/${model.id}/organization`,
            {
              labels: split(customLabels),
              collections: split(collections),
            },
            "PATCH",
          )
            .then(() => {
              onSaved();
            })
            .catch((e) => setEditError(errorMessage(e)))
            .finally(() => setSaving(false));
        }}
      >
        <p className="field-hint">
          {t(
            "Your labels and collections are kept when automatic metadata is refreshed.",
          )}
        </p>
        <label>
          {t("Custom labels")}
          <input
            aria-label={t("Custom labels")}
            value={customLabels}
            onChange={(e) => setCustomLabels(e.target.value)}
            placeholder={t("portraits, landscapes")}
          />
          <span className="field-hint">
            {t(
              "Separate labels with commas. Up to 24 labels, 40 characters each.",
            )}
          </span>
        </label>
        <label>
          {t("Collections")}
          <input
            aria-label={t("Collections")}
            value={collections}
            onChange={(e) => setCollections(e.target.value)}
            placeholder={t("Character design, To try")}
          />
          <span className="field-hint">
            {t(
              "Separate collections with commas. Up to 24 names, 60 characters each.",
            )}
          </span>
        </label>
        {editError && (
          <p className="error-inline" role="alert">
            {editError}
          </p>
        )}
        <div className="modal-actions">
          <button
            type="button"
            className="button secondary"
            disabled={saving}
            onClick={onClose}
          >
            {t("Cancel")}
          </button>
          <button className="button primary" disabled={saving}>
            {saving ? t("Saving…") : t("Save organization")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
