import { t } from "../../shared/i18n";
import { LoaderCircle, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api, errorMessage } from "../../shared/api/client";
import { formatBytes } from "../../shared/lib/format";
import { friendlyModelName } from "../../shared/lib/modelNames";
import { Modal } from "../../shared/ui/Modal";

export type ModelRemoval = {
  id: string;
  name: string;
  deletes_files: boolean;
  freed_bytes: number;
  kept_path: string | null;
  /** What depends on a chat model. Picture models leave these out. */
  chats?: number;
  other_uses?: number;
  replacement?: { id: string; name: string } | null;
};

/** Confirms removing one model and says plainly what happens to its files and chats. */
export function RemoveModel({
  name,
  path,
  onClose,
  onRemoved,
}: {
  name: string;
  /** The model's address, such as "/text/models/<id>". */
  path: string;
  onClose: () => void;
  onRemoved: (result: ModelRemoval) => void;
}) {
  const [plan, setPlan] = useState<ModelRemoval | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    api<ModelRemoval>(`${path}/removal`)
      .then((value) => current && setPlan(value))
      .catch((e) => current && setError(errorMessage(e)));
    return () => {
      current = false;
    };
  }, [path]);
  async function remove() {
    setBusy(true);
    setError("");
    try {
      onRemoved(await api<ModelRemoval>(path, undefined, "DELETE"));
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }
  return (
    <Modal
      title={t("Remove {value0}?", { value0: name })}
      onClose={() => !busy && onClose()}
    >
      <div className="remove-model">
        {!plan && !error && (
          <p className="muted">{t("Checking what will be removed…")}</p>
        )}
        {plan &&
          (plan.deletes_files ? (
            <p>
              {t(
                "This deletes the model from your computer and frees {value0} of disk space. You can download it again at any time.",
                { value0: formatBytes(plan.freed_bytes) },
              )}
            </p>
          ) : (
            <>
              <p>
                {t(
                  "Servus will stop using this model. You added it from your own file, so the file is not deleted and no disk space is freed. It stays here:",
                )}
              </p>
              <p className="remove-model-path">{plan.kept_path}</p>
            </>
          ))}
        {!!plan?.chats && (
          <p>
            {plan.replacement
              ? t(
                  "Your chats are kept. Chats that used this model ({count}) will continue with {value0}.",
                  {
                    count: plan.chats,
                    value0: friendlyModelName(plan.replacement.name),
                  },
                )
              : t(
                  "Your chats are kept. Chats that used this model ({count}) can continue after you add another model.",
                  { count: plan.chats },
                )}
          </p>
        )}
        {!!plan?.other_uses && (
          <p>
            {t(
              "Agents, tasks or workflows that use this model ({count}) will need another model chosen.",
              { count: plan.other_uses },
            )}
          </p>
        )}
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
            {t("Keep model")}
          </button>
          <button
            type="button"
            className="button danger"
            disabled={busy || !plan}
            onClick={() => void remove()}
          >
            {busy ? (
              <LoaderCircle size={16} className="spin" />
            ) : (
              <Trash2 size={16} />
            )}
            {t("Remove model")}
          </button>
        </div>
      </div>
    </Modal>
  );
}
