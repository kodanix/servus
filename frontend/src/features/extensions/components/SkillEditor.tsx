import { t } from "../../../shared/i18n";
import { ExtensionPath, ModelBindings } from "./ModelBindings";

import { Save } from "lucide-react";
import { api } from "../../../shared/api/client";
import { Modal } from "../../../shared/ui/Modal";

import { skillBody, extensionReadiness } from "../types";

import { OrganizationFields } from "../ExtensionDetails";

import type { ExtensionsPageController } from "../useExtensionsController";
type Props = Pick<
  ExtensionsPageController,
  | "catalog"
  | "skill"
  | "setSkill"
  | "busy"
  | "error"
  | "setNotice"
  | "run"
  | "groups"
>;
export function SkillEditor({
  catalog,
  skill,
  setSkill,
  busy,
  error,
  setNotice,
  run,
  groups,
}: Props) {
  const readiness = skill
    ? extensionReadiness(skill, "skills", catalog?.models || [])
    : null;
  return (
    <>
      {skill && (
        <Modal
          title={skill.id ? t("Configure skill") : t("New skill")}
          onClose={() => !busy && setSkill(null)}
          wide
        >
          <form
            className="extension-form skill-configuration"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await api(
                  "/extensions/skills" + (skill.id ? "/" + skill.id : ""),
                  skillBody(skill),
                  skill.id ? "PUT" : "POST",
                );
                setSkill(null);
                setNotice(
                  t("Skill saved. {value0}", {
                    value0: readiness?.detail || "",
                  }),
                );
              });
            }}
          >
            <p className="muted extension-editor-intro">
              {t(
                "Write how the model should help, then choose where these instructions apply.",
              )}
            </p>
            <div className="skill-editor-layout">
              <section className="form-stack" aria-label={t("Skill details")}>
                <label>
                  {t("Name")}
                  <input
                    required
                    maxLength={80}
                    value={skill.name}
                    onChange={(e) =>
                      setSkill({ ...skill, name: e.target.value })
                    }
                  />
                </label>
                <label>
                  {t("Description")}
                  <input
                    maxLength={500}
                    value={skill.description}
                    onChange={(e) =>
                      setSkill({ ...skill, description: e.target.value })
                    }
                  />
                </label>
                <OrganizationFields
                  key={skill.id || "new"}
                  item={skill}
                  groups={groups.filter((g) => g !== "Ungrouped")}
                  onChange={(change) => setSkill({ ...skill, ...change })}
                />
                <label>
                  {t("Instructions · Markdown")}
                  <textarea
                    aria-label={t("Skill instructions")}
                    className="skill-editor"
                    required
                    maxLength={24000}
                    value={skill.content}
                    onChange={(e) =>
                      setSkill({ ...skill, content: e.target.value })
                    }
                  />
                </label>
              </section>
              <aside
                className="skill-assignment-panel"
                aria-label={t("Skill activation")}
              >
                <h3>{t("Use this skill")}</h3>
                <p className="field-hint">
                  {t(
                    "Assignments apply to future replies. Chat profiles can select a smaller set of skills.",
                  )}
                </p>
                <ModelBindings
                  models={catalog?.models || []}
                  value={skill.model_ids}
                  onChange={(ids) => setSkill({ ...skill, model_ids: ids })}
                />
                <label className="check-label">
                  <input
                    type="checkbox"
                    checked={skill.enabled}
                    onChange={(e) =>
                      setSkill({ ...skill, enabled: e.target.checked })
                    }
                  />
                  {t("Enable this skill for assigned models")}
                </label>
                <p className="skill-activation-summary" role="status">
                  {readiness?.label}: {readiness?.detail}
                </p>
              </aside>
            </div>
            <ExtensionPath path={skill.path} />
            {skill.source && (
              <p className="path-note">
                {t("Source: ")}
                {skill.source}
                {skill.revision
                  ? t(" · commit {value0}", { value0: skill.revision })
                  : ""}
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
                onClick={() => setSkill(null)}
                disabled={busy}
              >
                {t("Cancel")}
              </button>
              <button className="button primary" disabled={busy}>
                <Save size={15} />
                {t("Save skill")}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
