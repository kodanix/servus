import { t } from "../../../shared/i18n";
import { useEffect, useState } from "react";
import { api } from "../../../shared/api/client";
import { Select } from "../../../shared/ui/Select";
import type { Config } from "../types";

export function ExecutionSettings({
  kind,
  config,
  onConfig,
}: {
  kind: "agent" | "workspace";
  config: Config;
  onConfig: (value: Config) => void;
}) {
  const [choices, setChoices] = useState<
    { id: string; name: string; enabled?: boolean; project_id?: string }[]
  >([]);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    void api<typeof choices>(kind === "agent" ? "/agents" : "/sandboxes")
      .then((value) => {
        if (alive) setChoices(value);
      })
      .catch(() => {
        if (alive)
          setError(
            t("Open {value0} to configure a {value1} first.", {
              value0: kind === "agent" ? "Agents" : "Project → Workspace",
              value1: kind,
            }),
          );
      });
    return () => {
      alive = false;
    };
  }, [kind]);
  const key = kind === "agent" ? "agent_id" : "workspace_id";
  return (
    <>
      <label>
        {kind === "agent" ? t("Enabled agent") : t("Project workspace")}
        <Select
          aria-label={t("Automation {value0}", { value0: kind })}
          value={String(config[key] || "")}
          onValueChange={(id) => {
            const item = choices.find((c) => c.id === id);
            onConfig({
              ...config,
              [key]: id,
              ...(item?.project_id ? { project_id: item.project_id } : {}),
            });
          }}
        >
          <option value="">
            {t("Choose ")}
            {kind}
          </option>
          {choices
            .filter((c) => kind !== "agent" || c.enabled)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
        </Select>
      </label>
      {(error || !choices.length) && (
        <p className="field-hint">
          {error ||
            t(
              "Create a {value0} first. Imported definitions stay disabled until configured.",
              { value0: kind },
            )}
        </p>
      )}
      {kind === "workspace" && (
        <>
          <label>
            {t("Source filename")}
            <input
              aria-label={t("Automation source filename")}
              value={String(config.filename || "task.py")}
              maxLength={84}
              onChange={(e) =>
                onConfig({ ...config, filename: e.target.value })
              }
            />
          </label>
          <label>
            {t("Command arguments")}
            <textarea
              aria-label={t("Automation command arguments")}
              rows={3}
              value={Array.isArray(config.argv) ? config.argv.join("\n") : ""}
              onChange={(e) =>
                onConfig({
                  ...config,
                  argv: e.target.value.split("\n").filter(Boolean),
                })
              }
            />
            <span className="field-hint">
              {t(
                "One argument per line, for example python then task.py. Runs inside the selected workspace with its limits.",
              )}
            </span>
          </label>
          <p className="field-hint">
            {t(
              "Incoming text must be source code, without Markdown fences. Results stay in the project workspace; standard output continues to the next step.",
            )}
          </p>
        </>
      )}
    </>
  );
}
