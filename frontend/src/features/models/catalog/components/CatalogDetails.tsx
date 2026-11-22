import { serverText } from "../../../../shared/i18n/messages";
import { getLocale, t } from "../../../../shared/i18n";

import { ArrowDownToLine, Check, ExternalLink, RefreshCw } from "lucide-react";
import { api } from "../../../../shared/api/client";
import { Modal } from "../../../../shared/ui/Modal";
import { size } from "../format";
import { CatalogTask } from "./CatalogTask";

import { isActive } from "../../../../shared/api/types";

import type { ModelDatabaseController } from "../useModelDatabase";
type Props = Pick<
  ModelDatabaseController,
  | "setSelected"
  | "token"
  | "setToken"
  | "error"
  | "notice"
  | "busy"
  | "active"
  | "detail"
  | "run"
  | "install"
>;
export function CatalogDetails({
  setSelected,
  token,
  setToken,
  error,
  notice,
  busy,
  active,
  detail,
  run,
  install,
}: Props) {
  return (
    <>
      {detail && (
        <Modal
          title={detail.name}
          wide
          onClose={() => {
            setSelected(null);
            setToken("");
          }}
        >
          <div className="catalog-detail">
            <div className="catalog-detail-identity">
              <CatalogTask task={detail.task} label={detail.task_label} />
              <p className="muted">{detail.repo}</p>
            </div>
            <div className="catalog-detail-summary">
              <div>
                <span>{t("Download size")}</span>
                <strong>{size(detail.download_bytes)}</strong>
              </div>
              <div>
                <span>{t("Estimated working memory")}</span>
                <strong>{size(detail.fit.estimated_bytes)}</strong>
              </div>
              <div>
                <span>{t("Use in Servus")}</span>
                <strong>
                  {detail.installed_id
                    ? t("Installed")
                    : detail.runner
                      ? t("Importer available")
                      : t("Catalog only")}
                </strong>
              </div>
            </div>
            <details className="catalog-metadata">
              <summary>{t("Labels & metadata")}</summary>
              <div className="catalog-tags">
                {detail.tags.map((t) => (
                  <span key={t}>{t}</span>
                ))}
              </div>
            </details>
            <div className="catalog-detail-grid">
              <section>
                <h3>{t("Download & compatibility")}</h3>
                <dl className="hardware-facts">
                  <dt>{t("All repository files")}</dt>
                  <dd>{size(detail.repository_bytes)}</dd>
                  <dt>{t("License")}</dt>
                  <dd>{detail.license}</dd>
                  <dt>{t("Revision")}</dt>
                  <dd>{detail.revision || t("Not reported")}</dd>
                </dl>
                <p>{t(detail.support)}</p>
                <p className="muted">{serverText(detail.fit.reason)}</p>
              </section>
              <section>
                <h3>{t("Published quality results")}</h3>
                {detail.evaluations.length ? (
                  detail.evaluations.map((e, i) => (
                    <div className="catalog-evaluation" key={i}>
                      <span>
                        {e.dataset}
                        <small>{e.name}</small>
                      </span>
                      <strong>{e.value.toLocaleString(getLocale())}</strong>
                    </div>
                  ))
                ) : (
                  <p className="muted">
                    {t(
                      "No structured evaluation was published in this model's metadata. Unrated does not mean a score of zero.",
                    )}
                  </p>
                )}
                <p className="field-hint">
                  {t(
                    "Publisher-reported results, not independently verified by Servus. Read the model card for evaluation conditions.",
                  )}
                </p>
              </section>
            </div>
            <details>
              <summary>
                {t("Files & download sizes ({count})", {
                  count: detail.files.length,
                })}
              </summary>
              <div className="catalog-file-list">
                {detail.files.map((file) => (
                  <div key={file.name}>
                    <span>
                      {file.selected && <Check size={12} />} {file.name}
                    </span>
                    <strong>{size(file.bytes)}</strong>
                  </div>
                ))}
              </div>
            </details>
            <div className="catalog-detail-actions">
              <a
                className="button secondary"
                href={detail.source_url}
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink size={15} />
                {t(" Model card & download files")}
              </a>
              <button
                className="button secondary"
                disabled={busy || !!active}
                onClick={() =>
                  void run(() =>
                    api("/catalog/refresh", { repos: [detail.repo] }),
                  )
                }
              >
                <RefreshCw size={15} />
                {t(" Refresh this model")}
              </button>
              {detail.runner && !detail.installed_id && (
                <>
                  {detail.gated && (
                    <label>
                      {t("Hugging Face read token")}
                      <input
                        aria-label={t("Catalog access token")}
                        type="password"
                        autoComplete="off"
                        value={token}
                        onChange={(e) => setToken(e.target.value)}
                      />
                    </label>
                  )}
                  <button
                    className="button primary"
                    disabled={
                      busy ||
                      !!(detail.download_job && isActive(detail.download_job))
                    }
                    onClick={() => void install(detail)}
                  >
                    <ArrowDownToLine size={15} />
                    {t(" Download to Servus")}
                  </button>
                </>
              )}
            </div>
            {error && (
              <p role="alert" className="error-inline">
                {error}
              </p>
            )}
            {notice && (
              <p role="status" className="catalog-notice">
                {notice}
              </p>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
