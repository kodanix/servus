import { t } from "../../../shared/i18n";
import { Plus, X } from "lucide-react";
import { Select } from "../../../shared/ui/Select";
import type { Recipe } from "./types";

export function EnvironmentFields({
  value,
  onChange,
  disabled = false,
}: {
  value: Recipe;
  onChange: (value: Recipe) => void;
  disabled?: boolean;
}) {
  const update = (changes: Partial<Recipe>) =>
    onChange({ ...value, ...changes });
  return (
    <div className="workspace-environment-fields">
      <div className="workspace-field-row">
        <label>
          {t("Language")}
          <Select
            aria-label={t("Workspace language")}
            value={value.template}
            disabled={disabled}
            onValueChange={(next) =>
              update({
                template: next as Recipe["template"],
                dependencies: [],
              })
            }
          >
            <option value="python">{t("Python 3.12")}</option>
            <option value="node">{t("Node.js 22")}</option>
          </Select>
        </label>
        <label>
          {t("Container engine")}
          <Select
            aria-label={t("Workspace engine")}
            value={value.engine}
            disabled={disabled}
            onValueChange={(next) =>
              update({ engine: next as Recipe["engine"] })
            }
          >
            <option value="auto">{t("Choose an available engine")}</option>
            <option value="podman">{t("Podman")}</option>
            <option value="docker">{t("Docker")}</option>
          </Select>
        </label>
      </div>
      <details>
        <summary>{t("Resources and dependencies")}</summary>
        <div className="workspace-field-row workspace-limits">
          <label>
            {t("CPU cores")}
            <input
              aria-label={t("Workspace CPU cores")}
              type="number"
              min="0.5"
              max="4"
              step="0.5"
              disabled={disabled}
              value={value.cpus}
              onChange={(e) => update({ cpus: Number(e.target.value) })}
            />
          </label>
          <label>
            {t("Memory (MiB)")}
            <input
              aria-label={t("Workspace memory")}
              type="number"
              min="256"
              max="4096"
              step="256"
              disabled={disabled}
              value={value.memory_mb}
              onChange={(e) => update({ memory_mb: Number(e.target.value) })}
            />
          </label>
          <label>
            {t("Scratch space (MiB)")}
            <input
              aria-label={t("Workspace scratch space")}
              type="number"
              min="16"
              max="256"
              step="16"
              disabled={disabled}
              value={value.scratch_mb}
              onChange={(e) => update({ scratch_mb: Number(e.target.value) })}
            />
          </label>
          <label>
            {t("Command timeout (seconds)")}
            <input
              aria-label={t("Workspace timeout")}
              type="number"
              min="5"
              max="600"
              disabled={disabled}
              value={value.timeout_seconds}
              onChange={(e) =>
                update({ timeout_seconds: Number(e.target.value) })
              }
            />
          </label>
        </div>
        <p className="muted">
          {value.template === "python"
            ? t(
                "Optional: add pinned wheel files from files.pythonhosted.org. Include every dependency; source builds are not supported.",
              )
            : t(
                "Optional: add pinned .tgz files from registry.npmjs.org. Your files must include package.json and a complete package-lock.json.",
              )}{" "}
          {t("Packages install inside the workspace, with networking off.")}
        </p>
        {value.dependencies.map((dependency, index) => (
          <div className="workspace-dependency" key={index}>
            <label>
              {t("Archive filename")}
              <input
                disabled={disabled}
                value={dependency.filename}
                placeholder={
                  value.template === "python"
                    ? t("package-1.0-py3-none-any.whl")
                    : t("package-1.0.tgz")
                }
                onChange={(e) =>
                  update({
                    dependencies: value.dependencies.map((item, i) =>
                      i === index
                        ? { ...item, filename: e.target.value }
                        : item,
                    ),
                  })
                }
              />
            </label>
            <label>
              {t("Direct download URL")}
              <input
                disabled={disabled}
                value={dependency.url}
                placeholder="https://…"
                onChange={(e) =>
                  update({
                    dependencies: value.dependencies.map((item, i) =>
                      i === index ? { ...item, url: e.target.value } : item,
                    ),
                  })
                }
              />
            </label>
            <label>
              {t("SHA-256 checksum")}
              <input
                disabled={disabled}
                value={dependency.sha256}
                placeholder={t("64-character checksum")}
                onChange={(e) =>
                  update({
                    dependencies: value.dependencies.map((item, i) =>
                      i === index
                        ? {
                            ...item,
                            sha256: e.target.value.trim().toLowerCase(),
                          }
                        : item,
                    ),
                  })
                }
              />
            </label>
            <button
              type="button"
              className="icon-button"
              aria-label={t("Remove dependency {value0}", {
                value0: index + 1,
              })}
              disabled={disabled}
              onClick={() =>
                update({
                  dependencies: value.dependencies.filter(
                    (_, i) => i !== index,
                  ),
                })
              }
            >
              <X size={16} />
            </button>
          </div>
        ))}
        <button
          type="button"
          className="button ghost"
          disabled={disabled || value.dependencies.length >= 30}
          onClick={() =>
            update({
              dependencies: [
                ...value.dependencies,
                { filename: "", url: "", sha256: "" },
              ],
            })
          }
        >
          <Plus size={15} />
          {t("Add dependency")}
        </button>
      </details>
    </div>
  );
}
