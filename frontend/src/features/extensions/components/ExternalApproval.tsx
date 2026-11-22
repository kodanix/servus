import { t } from "../../../shared/i18n";
import { api } from "../../../shared/api/client";
import { Modal } from "../../../shared/ui/Modal";

import type { ExtensionsPageController } from "../useExtensionsController";
type Props = Pick<
  ExtensionsPageController,
  | "busy"
  | "error"
  | "setNotice"
  | "approval"
  | "setApproval"
  | "confirmation"
  | "setConfirmation"
  | "run"
>;
export function ExternalApproval({
  busy,
  error,
  setNotice,
  approval,
  setApproval,
  confirmation,
  setConfirmation,
  run,
}: Props) {
  return (
    <>
      {approval && (
        <Modal
          title={t("Confirm external tool action")}
          onClose={() => !busy && setApproval(null)}
        >
          <form
            className="extension-form"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await api("/extensions/approvals/" + approval.id + "/confirm", {
                  confirmation,
                });
                setApproval(null);
                setNotice(t("External tool finished."));
              });
            }}
          >
            <p>
              <strong>
                {approval.server} · {approval.tool}
              </strong>
            </p>
            <pre>{JSON.stringify(approval.arguments, null, 2)}</pre>
            <p className="field-hint">
              {t("This will run the shown action on the external server.")}
            </p>
            <label>
              {t("Type the exact tool name")}
              <input
                aria-label={t("Confirm external tool name")}
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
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
                onClick={() =>
                  void run(async () => {
                    await api(
                      "/extensions/approvals/" + approval.id + "/reject",
                      {},
                    );
                    setApproval(null);
                  })
                }
              >
                {t("Reject action")}
              </button>
              <button
                className="button danger"
                disabled={busy || confirmation !== approval.tool}
              >
                {t("Confirm & run")}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
