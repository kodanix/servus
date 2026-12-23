import { getLocale, t } from "../../../../shared/i18n";

import {
  ArrowDownToLine,
  Check,
  ExternalLink,
  LoaderCircle,
  CircleHelp,
  CircleCheck,
  LockKeyhole,
} from "lucide-react";
import { number, size, sizeOf } from "../format";
import { isActive } from "../../../../shared/api/types";
import { CatalogTask, taskAppearance } from "./CatalogTask";
import type { ModelDatabaseController } from "../useModelDatabase";

type Props = Pick<
  ModelDatabaseController,
  | "metric"
  | "setSelected"
  | "setToken"
  | "busy"
  | "metricValue"
  | "filtered"
  | "install"
> & { advanced: boolean };

export function CatalogResults({
  advanced,
  metric,
  setSelected,
  setToken,
  busy,
  metricValue,
  filtered,
  install,
}: Props) {
  return (
    <div className="catalog-list">
      {filtered.map((model) => {
        const downloading =
          !!model.download_job && isActive(model.download_job);
        const openDetails = () => {
          setSelected(model.id);
          setToken("");
        };
        return (
          <article
            className={`catalog-card task-${taskAppearance(model.task).color}`}
            key={model.id}
            aria-label={model.repo}
          >
            <div className="catalog-identity">
              <CatalogTask task={model.task} label={model.task_label} />
              <h3>
                <button className="catalog-model-name" onClick={openDetails}>
                  {model.name}
                </button>
              </h3>
              <p className="catalog-publisher">{model.repo.split("/")[0]}</p>
              {(advanced || model.gated) && (
                <div className="catalog-tags">
                  <span>{model.license}</span>
                  {model.formats.slice(0, 2).map((format) => (
                    <span key={format}>{format}</span>
                  ))}
                  {model.gated && (
                    <span>
                      <LockKeyhole size={12} />
                      {t(" Access required")}
                    </span>
                  )}
                </div>
              )}
            </div>
            <dl className="catalog-numbers">
              <div className="catalog-download-size">
                <dt>
                  {model.download_bytes !== null
                    ? t("Download size")
                    : t("Weight files")}
                </dt>
                <dd>{size(sizeOf(model))}</dd>
                {model.selection_required && (
                  <small>{t("Choose a GGUF file")}</small>
                )}
              </div>
              {advanced && (
                <div>
                  <dt>{metric ? t("Evaluation") : t("Parameters")}</dt>
                  <dd>
                    {metric
                      ? (metricValue(model)?.toLocaleString(getLocale()) ??
                        t("Not rated"))
                      : model.parameters
                        ? number(model.parameters)
                        : t("Not reported")}
                  </dd>
                </div>
              )}
              <div>
                <dt>{t("Downloads / month")}</dt>
                <dd>{number(model.downloads)}</dd>
              </div>
            </dl>
            <div className="catalog-compatibility">
              <strong
                className={model.fit.recommended ? "catalog-recommended" : ""}
              >
                {model.fit.recommended ? (
                  <CircleCheck size={16} />
                ) : (
                  <CircleHelp size={16} />
                )}
                {model.fit.recommended
                  ? t("Recommended for this PC")
                  : model.runner
                    ? t("Check requirements")
                    : t("Catalog only")}
              </strong>
              {advanced && (
                <p>
                  {model.runner
                    ? model.fit.status === "fits"
                      ? t("Estimated memory fit")
                      : t("Memory fit needs review")
                    : t("No built-in runner for this model")}
                </p>
              )}
              {advanced && model.fit.estimated_bytes !== null && (
                <span>
                  {t("Working memory ~")}
                  {size(model.fit.estimated_bytes)}
                </span>
              )}
              {model.installed_id && (
                <span className="catalog-installed">
                  <Check size={14} />
                  {t(" Installed")}
                </span>
              )}
              {downloading && (
                <span className="catalog-installed" role="status">
                  <LoaderCircle className="spin" size={14} />
                  {t(" Downloading ·")}{" "}
                  {Math.round(model.download_job!.progress)}%
                </span>
              )}
            </div>
            <div className="catalog-card-actions">
              <button className="button secondary small" onClick={openDetails}>
                {t("Details")}
              </button>
              {!model.installed_id &&
                !downloading &&
                (model.runner ? (
                  <button
                    className="button primary small"
                    disabled={busy}
                    onClick={() =>
                      model.gated ? openDetails() : void install(model)
                    }
                  >
                    <ArrowDownToLine size={14} />{" "}
                    {model.gated
                      ? t("Set up access")
                      : model.selection_required
                        ? t("Choose file")
                        : t("Download")}
                  </button>
                ) : (
                  <a
                    className="button secondary small"
                    href={model.source_url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t("Source ")}
                    <ExternalLink size={13} />
                  </a>
                ))}
            </div>
          </article>
        );
      })}
    </div>
  );
}
