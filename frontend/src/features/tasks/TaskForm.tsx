import { SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import type { Project } from "../../shared/api/types";
import { t } from "../../shared/i18n";
import { useAdvancedFeatures } from "../../shared/lib/advancedFeatures";
import { friendlyModelName } from "../../shared/lib/modelNames";
import {
  ContextSettings,
  contextDefaults,
  type ContextValues,
} from "../../shared/model/ContextSettings";
import { Select } from "../../shared/ui/Select";
import { SwitchRow } from "../../shared/ui/SettingRow";
import { TaskSchedule } from "./TaskSchedule";
import { TaskSources, type TaskSourceProps } from "./TaskSources";
import type { TaskDefinition, TaskModel, TaskTemplate } from "./types";

/** What to do first, then the files, then when. Everything else has a sensible answer already. */
export function TaskForm({
  value,
  onChange,
  projects,
  models,
  workflows,
  template,
  editing,
  ...sources
}: TaskSourceProps & {
  value: TaskDefinition;
  onChange: (next: TaskDefinition) => void;
  projects: Project[];
  models: TaskModel[];
  workflows: { id: string; name: string }[];
  template?: TaskTemplate;
  editing: boolean;
}) {
  const advanced = useAdvancedFeatures();
  const [contextOpen, setContextOpen] = useState(false);
  const patch = (changes: Partial<TaskDefinition>) =>
    onChange({ ...value, ...changes });
  const settings = (changes: Partial<TaskDefinition["settings"]>) =>
    patch({
      settings: { ...value.settings, ...changes } as TaskDefinition["settings"],
    });
  return (
    <div className="task-form">
      {value.kind === "workflow" ? (
        <label>
          {t("Automation")}
          <Select
            value={value.workflow_id || ""}
            onValueChange={(workflow_id) =>
              patch({ workflow_id: workflow_id || null })
            }
          >
            <option value="">{t("Choose an automation")}</option>
            {workflows.map((workflow) => (
              <option value={workflow.id} key={workflow.id}>
                {workflow.name}
              </option>
            ))}
          </Select>
        </label>
      ) : (
        <>
          <label>
            {t(template?.input_label || "Input")}
            <textarea
              rows={value.kind === "table_review" ? 7 : 5}
              value={value.input_text}
              maxLength={40000}
              onChange={(event) => patch({ input_text: event.target.value })}
              placeholder={
                value.kind === "table_review"
                  ? t("Paste a table here, or add a CSV file below")
                  : t("Type or paste it here")
              }
            />
          </label>
          <label>
            {t("How should it be?")}
            <textarea
              rows={3}
              value={value.instructions}
              maxLength={8000}
              onChange={(event) => patch({ instructions: event.target.value })}
              placeholder={t("For example: short, friendly, in Spanish")}
            />
          </label>
        </>
      )}
      {value.kind !== "workflow" && (
        <TaskSources value={value} patch={patch} {...sources} />
      )}
      <TaskSchedule
        value={value.schedule}
        hasFolder={value.input_sources.some((item) => item.kind === "folder")}
        onChange={(changes) =>
          patch({ schedule: { ...value.schedule, ...changes } })
        }
      />
      <details className="more-options">
        <summary>
          <SlidersHorizontal size={16} />
          {t("More options")}
        </summary>
        <div className="task-more">
          <div className="task-fields">
            <label>
              {t("Name")}
              <input
                value={value.name}
                maxLength={100}
                onChange={(event) => patch({ name: event.target.value })}
              />
            </label>
            <label>
              {t("Save results in")}
              <Select
                value={value.project_id}
                disabled={editing || sources.busy}
                onValueChange={(project_id) =>
                  patch({ project_id, document_ids: [], input_sources: [] })
                }
              >
                <option value="">{t("My tasks")}</option>
                {projects
                  .filter((project) => !project.archived)
                  .map((project) => (
                    <option value={project.id} key={project.id}>
                      {project.name}
                    </option>
                  ))}
              </Select>
            </label>
          </div>
          {template?.requires_model && (
            <label>
              {t("Model")}
              <Select
                value={value.model_id || ""}
                onValueChange={(model_id) =>
                  patch({ model_id: model_id || null, model_ref: null })
                }
              >
                <option value="">{t("Choose a model")}</option>
                {models.map((model) => (
                  <option key={model.id} value={model.id}>
                    {advanced || model.execution === "provider"
                      ? model.name
                      : friendlyModelName(model.name)}
                    {model.execution === "provider"
                      ? ` (${t("Cloud AI")})`
                      : ""}
                  </option>
                ))}
              </Select>
              {value.model_id?.startsWith("provider:") && (
                <span className="muted">
                  {t("Your text and files are sent to this service.")}
                </span>
              )}
            </label>
          )}
          <SwitchRow
            title={t("Task is on")}
            checked={value.enabled}
            onChange={(enabled) => patch({ enabled })}
          />
          {advanced && template?.requires_model && (
            <>
              <div className="task-fields">
                <label>
                  {t("Longest answer (tokens)")}
                  <input
                    type="number"
                    min={32}
                    max={131072}
                    value={Number(value.settings.max_tokens || 2048)}
                    onChange={(event) =>
                      settings({ max_tokens: Number(event.target.value) })
                    }
                  />
                </label>
                <label>
                  {t("Creativity")}
                  <input
                    type="number"
                    min={0}
                    max={1.5}
                    step={0.1}
                    value={Number(value.settings.temperature ?? 0.2)}
                    onChange={(event) =>
                      settings({ temperature: Number(event.target.value) })
                    }
                  />
                </label>
              </div>
              <details
                className="task-disclosure"
                onToggle={(event) => setContextOpen(event.currentTarget.open)}
              >
                <summary>{t("Model memory")}</summary>
                {contextOpen && (
                  <div className="task-disclosure-body">
                    <ContextSettings
                      modelId={value.model_id || ""}
                      value={contextDefaults(
                        value.settings as Partial<ContextValues>,
                      )}
                      onChange={(next) => settings(next)}
                      showCompaction={false}
                    />
                  </div>
                )}
              </details>
            </>
          )}
        </div>
      </details>
    </div>
  );
}
