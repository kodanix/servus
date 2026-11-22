import { t } from "../../../shared/i18n";
import { ArrowDownToLine, Copy, RotateCcw, Star } from "lucide-react";
import { useState } from "react";
import type { Output } from "../../../shared/api/types";
import { imageUrl } from "../../../shared/api/types";
import { Modal } from "../../../shared/ui/Modal";

export function OutputPreview({
  output,
  onClose,
  onReuse,
  onFavorite,
  favoriteBusy,
}: {
  output: Output;
  onClose: () => void;
  onReuse: () => void;
  onFavorite: () => void;
  favoriteBusy: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(output.prompt);
      setCopied(true);
    } catch {
      setCopyError(t("Select the prompt text below to copy it."));
    }
  }
  return (
    <Modal title={t("Image details")} onClose={onClose} wide>
      <div className="output-preview">
        <div className="preview-image">
          <img src={imageUrl(output.id)} alt={output.prompt} />
        </div>
        <div className="preview-details">
          <div className="label-line">
            <h3>{t("Prompt")}</h3>
            <button className="text-button" onClick={copy}>
              <Copy size={13} />
              {copied ? t("Copied") : t("Copy")}
            </button>
          </div>
          <p className="full-prompt">{output.prompt}</p>
          {copyError && (
            <p role="status" className="field-hint">
              {copyError}
            </p>
          )}
          <dl>
            <div>
              <dt>{t("Model")}</dt>
              <dd>{output.model_name}</dd>
            </div>
            <div>
              <dt>{t("Dimensions")}</dt>
              <dd>
                {output.settings.width} × {output.settings.height}
              </dd>
            </div>
            <div>
              <dt>{t("Seed")}</dt>
              <dd>{output.seed ?? t("Not recorded")}</dd>
            </div>
            <div>
              <dt>{t("Steps")}</dt>
              <dd>
                {output.settings.num_inference_steps ?? t("Not recorded")}
              </dd>
            </div>
            <div>
              <dt>{t("Generation time")}</dt>
              <dd>
                {output.seconds !== null
                  ? t("{value0}s", { value0: output.seconds })
                  : t("Not recorded")}
              </dd>
            </div>
          </dl>
          <button
            className={`button secondary favorite-action ${output.favorite ? "is-favorite" : ""}`}
            onClick={onFavorite}
            disabled={favoriteBusy}
            aria-pressed={!!output.favorite}
          >
            <Star size={16} fill={output.favorite ? "currentColor" : "none"} />
            {output.favorite
              ? t("Remove from favorites")
              : t("Add to favorites")}
          </button>
          <button
            className="button primary"
            onClick={onReuse}
            disabled={!output.request}
          >
            <RotateCcw size={16} />
            {t("Use these settings")}
          </button>
          <a
            className="button secondary"
            href={`${imageUrl(output.id)}?download=true`}
            download
          >
            <ArrowDownToLine size={16} />
            {t("Save a copy")}
          </a>
          <p className="field-hint">
            {t(
              "The original and its settings are already in your project folder.",
            )}
          </p>
        </div>
      </div>
    </Modal>
  );
}
