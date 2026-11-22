import { t } from "../../../shared/i18n";
import { Check, Image, LayoutGrid, Mic, Volume2 } from "lucide-react";
import type { ProjectTemplateResponse } from "../../../shared/api/generated";

export const templateIcons = {
  "text-to-image": Image,
  "speech-to-text": Mic,
  "text-to-speech": Volume2,
  custom: LayoutGrid,
};

export function ProjectTemplatePicker({
  templates,
  value,
  onChange,
  disabled,
}: {
  templates: ProjectTemplateResponse[];
  value: ProjectTemplateResponse["id"];
  onChange: (value: ProjectTemplateResponse["id"]) => void;
  disabled: boolean;
}) {
  return (
    <fieldset className="project-template-picker" disabled={disabled}>
      <legend>{t("What would you like to create?")}</legend>
      <div className="project-template-grid">
        {templates.map((template) => {
          const Icon = templateIcons[template.id];
          return (
            <label
              className="project-template-card"
              data-template={template.id}
              key={template.id}
            >
              <input
                className="project-template-radio"
                type="radio"
                autoFocus={value === template.id}
                name="project-template"
                aria-label={t(template.title)}
                aria-describedby={`template-description-${template.id}`}
                value={template.id}
                checked={value === template.id}
                onChange={() => onChange(template.id)}
              />
              <Icon size={22} aria-hidden="true" />
              <span className="project-template-copy">
                <strong>{t(template.title)}</strong>
                <span id={`template-description-${template.id}`}>
                  {t(template.description)}
                </span>
                {template.setup_required && (
                  <small>{t("Audio setup required")}</small>
                )}
              </span>
              <Check size={16} className="template-check" aria-hidden="true" />
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
