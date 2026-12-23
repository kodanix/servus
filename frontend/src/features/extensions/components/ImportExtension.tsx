import { t } from "../../../shared/i18n";
import { Select } from "../../../shared/ui/Select";

import { api } from "../../../shared/api/client";
import { Modal } from "../../../shared/ui/Modal";
import type { Connection, Skill } from "../types";

import type { ExtensionsPageController } from "../useExtensionsController";
type Props = Pick<
  ExtensionsPageController,
  | "setTab"
  | "setSkill"
  | "setConnection"
  | "source"
  | "setSource"
  | "importKind"
  | "setImportKind"
  | "importing"
  | "setImporting"
  | "busy"
  | "error"
  | "setNotice"
  | "run"
>;
export function ImportExtension({
  setTab,
  setSkill,
  setConnection,
  source,
  setSource,
  importKind,
  setImportKind,
  importing,
  setImporting,
  busy,
  error,
  setNotice,
  run,
}: Props) {
  return (
    <>
      {importing && (
        <Modal
          title={t("Get from a link or file")}
          onClose={() => !busy && setImporting(false)}
        >
          <form
            className="extension-form"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                const result = await api<Skill | Connection>(
                  "/extensions/import",
                  { source, kind: importKind },
                );
                setImporting(false);
                setSource("");
                if (importKind === "skill") {
                  setSkill(result as Skill);
                  setTab("skills");
                } else {
                  setConnection(result as Connection);
                  setTab("mcp");
                }
                setNotice(t("Here it is. Read it, then switch it on."));
              });
            }}
          >
            <label>
              {t("What is it?")}
              <Select
                value={importKind}
                onValueChange={(nextValue) =>
                  setImportKind(nextValue as "skill" | "mcp")
                }
              >
                <option value="skill">{t("A skill (SKILL.md)")}</option>
                <option value="mcp">{t("A connection (mcp.json)")}</option>
              </Select>
            </label>
            <label>
              {t("GitHub link or file on this computer")}
              <input
                aria-label={t("Extension source")}
                required
                value={source}
                onChange={(e) => setSource(e.target.value)}
                placeholder={t("C:\\Skills\\SKILL.md or https://github.com/…")}
              />
            </label>
            <p className="field-hint">
              {t(
                "Servus only gets this one text file. It stays off until you switch it on.",
              )}
            </p>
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
                onClick={() => setImporting(false)}
              >
                {t("Cancel")}
              </button>
              <button className="button primary" disabled={busy}>
                {t("Get it")}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
