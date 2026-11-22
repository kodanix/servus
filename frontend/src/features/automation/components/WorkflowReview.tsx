import { serverText } from "../../../shared/i18n/messages";
import { t } from "../../../shared/i18n";
import { LoaderCircle, Play } from "lucide-react";
import { api } from "../../../shared/api/client";

import { Modal } from "../../../shared/ui/Modal";

import type { Run } from "../types";

import type { AutomationPageController } from "../useAutomationController";
type Props = Pick<
  AutomationPageController,
  | "setRunId"
  | "setTab"
  | "review"
  | "setReview"
  | "busy"
  | "error"
  | "refresh"
  | "save"
  | "perform"
  | "onChanged"
>;
export function WorkflowReview({
  setRunId,
  setTab,
  review,
  setReview,
  busy,
  error,
  refresh,
  save,
  perform,
  onChanged,
}: Props) {
  return (
    <>
      {review && (
        <Modal
          title={t("Ready to run?")}
          onClose={() => !busy && setReview(null)}
        >
          <div className="workflow-review">
            <p>{review.workflow.name}</p>
            <div className="review-counts">
              <div>
                <strong>{review.plan.model_count}</strong>
                <span>{t("models to organize")}</span>
              </div>
              <div>
                <strong>{review.plan.image_count}</strong>
                <span>{t("images to generate")}</span>
              </div>
            </div>
            {(review.plan.text_count > 0 || review.plan.file_count > 0) && (
              <div className="review-counts">
                <div>
                  <strong>{review.plan.text_count}</strong>
                  <span>{t("model replies")}</span>
                </div>
                <div>
                  <strong>{review.plan.file_count}</strong>
                  <span>{t("text exports")}</span>
                </div>
              </div>
            )}
            <ol>
              {review.plan.steps.map((s) => (
                <li key={s.id}>
                  <span>{s.title}</span>
                  <strong>{s.count}</strong>
                </li>
              ))}
            </ol>
            <p className="field-hint">
              {serverText(review.plan.note)}
              {t(" Runs share the local worker with generation and training.")}
            </p>
            <div className="modal-actions">
              <button
                className="button secondary"
                disabled={busy}
                onClick={() => setReview(null)}
              >
                {t("Keep editing")}
              </button>
              <button
                className="button primary"
                disabled={busy}
                onClick={() =>
                  void perform(async () => {
                    const saved = await save(review.workflow);
                    const started = await api<Run>(
                      `/automations/${saved.id}/run`,
                      {},
                    );
                    setRunId(started.id);
                    setReview(null);
                    await refresh();
                    onChanged();
                    setTab("editor");
                  })
                }
              >
                {busy ? (
                  <LoaderCircle size={16} className="spin" />
                ) : (
                  <Play size={16} />
                )}
                {t("Run workflow")}
              </button>
            </div>
            {error && (
              <p className="error-inline" role="alert">
                {error}
              </p>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
