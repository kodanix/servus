import { t } from "../../../shared/i18n";
import { Copy } from "lucide-react";
import { useState } from "react";

import type { Model } from "../types";
import { toggle } from "../types";

export function ModelBindings({
  models,
  value,
  onChange,
}: {
  models: Model[];
  value: string[];
  onChange: (v: string[]) => void;
}) {
  return (
    <fieldset className="binding-models">
      <legend>{t("Models that use it")}</legend>
      {models.length ? (
        models.map((m) => (
          <label key={m.id}>
            <input
              type="checkbox"
              checked={value.includes(m.id)}
              onChange={() => onChange(toggle(value, m.id))}
            />
            <span>
              {m.name}
              <small>
                {m.type === "provider"
                  ? t("Cloud AI")
                  : m.type === "text_model"
                    ? t("On this computer")
                    : t("Picture model")}
              </small>
            </span>
          </label>
        ))
      ) : (
        <p className="muted">{t("Add a model first.")}</p>
      )}
    </fieldset>
  );
}
export function ExtensionPath({ path }: { path?: string }) {
  const [copied, setCopied] = useState(false);
  if (!path) return null;
  return (
    <div className="extension-path">
      <code>{path}</code>
      <button
        className="icon-button"
        aria-label={t("Copy extension path")}
        onClick={() =>
          void navigator.clipboard
            .writeText(path)
            .then(() => setCopied(true))
            .catch(() => setCopied(false))
        }
      >
        <Copy size={14} />
      </button>
      {copied && <small>{t("Copied")}</small>}
    </div>
  );
}
