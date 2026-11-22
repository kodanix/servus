import { t } from "../../../shared/i18n";
import type { ModelLabel } from "../../../shared/api/types";

const sources: Record<string, string> = {
  detected: t("Detected from the model files"),
  publisher: t(
    "Publisher tag · describes the model, not a guarantee about its output",
  ),
  import: t("Selected when importing"),
  custom: t("Your custom label"),
};

export function ModelLabels({ labels = [] }: { labels?: ModelLabel[] }) {
  return (
    <div className="model-labels" aria-label={t("Model labels")}>
      {labels.map((label) => (
        <span
          className={`model-label ${label.source}`}
          key={`${label.category}:${label.name}`}
          title={sources[label.source] || label.source}
        >
          {label.source === "publisher" && (
            <span className="publisher-dot" aria-hidden="true" />
          )}
          {label.name}
          <span className="sr-only">
            {" "}
            — {sources[label.source] || label.source}
          </span>
        </span>
      ))}
    </div>
  );
}
