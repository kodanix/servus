import { t } from "../../../shared/i18n";
import { ExtensionPath, ModelBindings } from "./ModelBindings";

import { Save } from "lucide-react";
import { api } from "../../../shared/api/client";
import { SwitchRow } from "../../../shared/ui/SettingRow";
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
          title={skill.id ? t("Change skill") : t("New skill")}
          onClose={() => !busy && setSkill(null)}
        >
          <form
            className="extension-form"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await api(
                  "/extensions/skills" + (skill.id ? "/" + skill.id : ""),
                  skillBody(skill),
                  skill.id ? "PUT" : "POST",
                );
                setSkill(null);
                setNotice(t("Skill saved."));
              });
            }}
          >
            <label>
              {t("Name")}
              <input
                required
                autoFocus={!skill.id}
                maxLength={80}
                placeholder={t("For example: My writing style")}
                value={skill.name}
                onChange={(e) => setSkill({ ...skill, name: e.target.value })}
              />
            </label>
            <label>
              {t("What should Servus do?")}
              <textarea
                aria-label={t("What should Servus do?")}
                className="skill-editor"
                required
                maxLength={24000}
                placeholder={t(
                  "Write it like you would tell a friend. For example: Keep answers short. Always end emails with “Kind regards, Anna”.",
                )}
                value={skill.content}
                onChange={(e) =>
                  setSkill({ ...skill, content: e.target.value })
                }
              />
            </label>
            <SwitchRow
              title={t("Use this skill")}
              text={readiness?.detail}
              checked={skill.enabled}
              onChange={(enabled) => setSkill({ ...skill, enabled })}
            />
            <details className="extension-more">
              <summary>{t("More options")}</summary>
              <div className="extension-form">
                <label>
                  {t("Short description")}
                  <input
                    maxLength={500}
                    value={skill.description}
                    onChange={(e) =>
                      setSkill({ ...skill, description: e.target.value })
                    }
                  />
                </label>
                <ModelBindings
                  models={catalog?.models || []}
                  value={skill.model_ids}
                  onChange={(ids) => setSkill({ ...skill, model_ids: ids })}
                />
                <OrganizationFields
                  key={skill.id || "new"}
                  item={skill}
                  groups={groups.filter((g) => g !== "Ungrouped")}
                  onChange={(change) => setSkill({ ...skill, ...change })}
                />
                <ExtensionPath path={skill.path} />
                {skill.source && (
                  <p className="path-note">
                    {t("Source: ")}
                    {skill.source}
                    {skill.revision
                      ? t(" (version {value0})", { value0: skill.revision })
                      : ""}
                  </p>
                )}
              </div>
            </details>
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
                {t("Save")}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
