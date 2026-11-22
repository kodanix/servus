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
          title={t("Import an extension")}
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
                setNotice(
                  t(
                    "Imported disabled. Review the file and choose its models.",
                  ),
                );
              });
            }}
          >
            <label>
              {t("Extension type")}
              <Select
                value={importKind}
                onValueChange={(nextValue) =>
                  setImportKind(nextValue as "skill" | "mcp")
                }
              >
                <option value="skill">{t("Skill · SKILL.md")}</option>
                <option value="mcp">{t("MCP configuration · mcp.json")}</option>
              </Select>
            </label>
            <label>
              {t("Local path or GitHub link")}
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
                "Use a local file/folder, a public repository with the file at its root, or its GitHub blob link. Only that text file is fetched, pinned to its commit. No Git installation is needed.",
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
                {t("Import & review")}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
