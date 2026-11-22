import { t } from "../../shared/i18n";
import {
  ContextSettings,
  contextDefaults,
} from "../../shared/model/ContextSettings";
import type { Edge } from "@xyflow/react";
import { ArrowRight, Trash2, X } from "lucide-react";
import { useState } from "react";
import type { Model, Project } from "../../shared/api/types";
import { Select } from "../../shared/ui/Select";
import { catalog, dimensions } from "./catalog";
import type { Config, FlowNode, TextChoice } from "./types";
import { ExecutionSettings } from "./components/ExecutionSettings";

export function Inspector({
  node,
  nodes,
  edges,
  models,
  textModels,
  projects,
  onConfig,
  onRemove,
  onConnect,
  onDisconnect,
  canConnect,
  onNewProject,
}: {
  node: FlowNode | undefined;
  nodes: FlowNode[];
  edges: Edge[];
  models: Model[];
  textModels: TextChoice[];
  projects: Project[];
  onConfig: (config: Config) => void;
  onRemove: () => void;
  onConnect: (source: string, target: string) => void;
  onDisconnect: (id: string) => void;
  canConnect: (source: string, target: string) => boolean;
  onNewProject: () => void;
}) {
  const [target, setTarget] = useState("");
  if (!node)
    return (
      <aside className="flow-inspector inspector-empty">
        <ArrowRight size={26} />
        <h3>{t("Make it your own")}</h3>
        <p>
          {t(
            "Select a step to edit it. Drag between the dots to connect steps, or use the connection picker here.",
          )}
        </p>
        <p className="field-hint">
          {t(
            "Arrows carry models, prompts, or images. Only matching steps can connect.",
          )}
        </p>
      </aside>
    );
  const { kind, config: c } = node.data;
  const info = catalog[kind];
  const update = (key: string, value: Config[string]) =>
    onConfig({ ...c, [key]: value });
  const choices = nodes.filter((n) => canConnect(node.id, n.id));
  const selectedTarget = choices.some((n) => n.id === target)
    ? target
    : choices[0]?.id || "";
  const text = (key: string) => String(c[key] ?? "");
  const selectedModel = textModels.find(
    (m) =>
      m.id === c.model_id ||
      (c.model_ref &&
        typeof c.model_ref === "object" &&
        !Array.isArray(c.model_ref) &&
        m.model_ref?.connection_id === c.model_ref.connection_id &&
        m.model_ref?.remote_model_id === c.model_ref.remote_model_id),
  );
  return (
    <aside className="flow-inspector">
      <div className="inspector-heading">
        <span className="eyebrow">{t("STEP SETTINGS")}</span>
        <button
          className="icon-button"
          aria-label={t("Remove selected step")}
          onClick={onRemove}
        >
          <Trash2 size={16} />
        </button>
      </div>
      <h3>{info.title}</h3>
      <p className="field-hint">{info.description}</p>
      <div className="inspector-fields">
        {(kind === "agent" || kind === "workspace") && (
          <ExecutionSettings kind={kind} config={c} onConfig={onConfig} />
        )}
        {kind === "models" && (
          <>
            <label>
              {t("Models")}
              <Select
                multiple
                aria-label={t("Workflow models")}
                placeholder={t("All installed models")}
                value={Array.isArray(c.ids) ? c.ids : []}
                onValueChange={(nextValue) => update("ids", nextValue)}
              >
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </Select>
            </label>
            <button className="text-button" onClick={() => update("ids", [])}>
              {t("Use all installed models")}
            </button>
            <p className="field-hint">
              {t(
                "No selection means all models. The list is captured when you run.",
              )}
            </p>
          </>
        )}
        {kind === "filter" && (
          <>
            <label>
              {t("Architecture")}
              <Select
                value={text("family")}
                onValueChange={(nextValue) => update("family", nextValue)}
              >
                <option value="">{t("Any architecture")}</option>
                <option value="sd">{t("SD 1.x")}</option>
                <option value="sdxl">{t("SDXL")}</option>
                <option value="flux">{t("FLUX.1")}</option>
              </Select>
            </label>
            <label>
              {t("Model type")}
              <Select
                value={text("kind")}
                onValueChange={(nextValue) => update("kind", nextValue)}
              >
                <option value="">{t("Any type")}</option>
                <option value="model">{t("Base model")}</option>
                <option value="lora">{t("LoRA")}</option>
              </Select>
            </label>
            <label>
              {t("Source")}
              <Select
                value={text("source")}
                onValueChange={(nextValue) => update("source", nextValue)}
              >
                <option value="">{t("Any source")}</option>
                <option value="local">{t("Local files")}</option>
                <option value="huggingface">{t("Hugging Face")}</option>
                <option value="training">{t("Trained in Servus")}</option>
              </Select>
            </label>
            <label>
              {t("Label matches")}
              <input
                maxLength={60}
                value={text("tag")}
                placeholder={t("e.g. anime")}
                onChange={(e) => update("tag", e.target.value)}
              />
            </label>
          </>
        )}
        {kind === "groups" && (
          <fieldset>
            <legend>{t("Group by")}</legend>
            {dimensions.map((d) => (
              <label className="check-option" key={d}>
                <input
                  type="checkbox"
                  checked={
                    Array.isArray(c.dimensions) && c.dimensions.includes(d)
                  }
                  onChange={(e) =>
                    update(
                      "dimensions",
                      e.target.checked
                        ? [...((c.dimensions as string[]) || []), d]
                        : ((c.dimensions as string[]) || []).filter(
                            (v) => v !== d,
                          ),
                    )
                  }
                />
                {d === "architecture"
                  ? t("Architecture")
                  : d === "type"
                    ? t("Type")
                    : d === "style"
                      ? t("Style")
                      : t("Source")}
              </label>
            ))}
            <p className="field-hint">
              {t(
                "Style uses declared tags. Missing style metadata stays Unclassified.",
              )}
            </p>
          </fieldset>
        )}
        {kind === "tag" && (
          <label>
            {t("Labels, separated by commas")}
            <input
              value={Array.isArray(c.labels) ? c.labels.join(",") : ""}
              placeholder={t("favorite style, portraits")}
              onChange={(e) => update("labels", e.target.value.split(","))}
            />
            <span className="field-hint">
              {t(
                "Up to 24 labels, 40 characters each. Existing labels are kept.",
              )}
            </span>
          </label>
        )}
        {kind === "collection" && (
          <label>
            {t("Collection name")}
            <input
              maxLength={60}
              value={text("name")}
              placeholder={t("e.g. Character design")}
              onChange={(e) => update("name", e.target.value)}
            />
          </label>
        )}
        {kind === "prompts" && (
          <label>
            {t("Prompts")}
            <textarea
              aria-label={t("Prompts")}
              rows={9}
              value={Array.isArray(c.prompts) ? c.prompts.join("\n") : ""}
              placeholder={t(
                "A quiet cabin in a snowy forest\nAn orange sailboat at sunset",
              )}
              onChange={(e) => update("prompts", e.target.value.split("\n"))}
            />
            <span className="field-hint">
              {t(
                "One prompt per line. Up to 20 prompts and 40 images per run.",
              )}
            </span>
          </label>
        )}
        {kind === "template" && (
          <label>
            {t("Template")}
            <textarea
              aria-label={t("Template")}
              rows={8}
              value={text("template")}
              maxLength={8000}
              onChange={(e) => update("template", e.target.value)}
            />
            <span className="field-hint">
              {t("Include ")}
              {t("{input}")}
              {t(" where each original prompt should appear.")}
            </span>
          </label>
        )}
        {kind === "text" && (
          <>
            <label>
              {t("Text model")}
              <Select
                value={selectedModel?.id || text("model_id")}
                onValueChange={(value) => {
                  const model = textModels.find((m) => m.id === value);
                  onConfig({
                    ...c,
                    model_id: value,
                    model_ref: model?.model_ref || null,
                    context_window: Math.min(
                      Number(c.context_window || 4096),
                      model?.context_window || 8192,
                    ),
                    max_tokens: Math.min(
                      Number(c.max_tokens || 512),
                      model?.max_output_tokens || 2048,
                    ),
                  });
                }}
              >
                <option value="">{t("Choose a text model")}</option>
                {textModels.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.name}
                    {model.execution === "provider"
                      ? t(" · API ({value0})", {
                          value0: model.provider_name || "connected",
                        })
                      : t(" · Local")}
                  </option>
                ))}
              </Select>
            </label>
            {!textModels.length && (
              <p className="field-hint">
                {t("Import a chat model from Chat or Models → Database first.")}
              </p>
            )}
            <label>
              {t("Instructions")}
              <textarea
                rows={5}
                maxLength={8000}
                value={text("system_prompt")}
                onChange={(e) => update("system_prompt", e.target.value)}
              />
            </label>
            <label>
              {t("Temperature")}
              <input
                type="number"
                min={0}
                max={2}
                step={0.1}
                value={Number(c.temperature ?? 0.7)}
                onChange={(e) => update("temperature", Number(e.target.value))}
              />
            </label>
            <label>
              {t("Maximum reply tokens")}
              <input
                type="number"
                min={32}
                max={selectedModel?.max_output_tokens || 2048}
                value={Number(c.max_tokens ?? 512)}
                onChange={(e) => update("max_tokens", Number(e.target.value))}
              />
            </label>
            <ContextSettings
              modelId={selectedModel?.id || ""}
              value={contextDefaults({
                context_mode: c.context_mode === "manual" ? "manual" : "auto",
                context_preference:
                  c.context_preference === "speed" ? "speed" : "balanced",
                context_target: Number(c.context_target ?? 65536),
                context_window: Number(c.context_window ?? 4096),
                context_limit: c.context_limit ? Number(c.context_limit) : null,
                auto_compact: c.auto_compact !== false,
                memory_reserve_mb: Number(c.memory_reserve_mb ?? 1024),
              })}
              onChange={(value) => onConfig({ ...c, ...value })}
            />
          </>
        )}
        {(kind === "generate" || kind === "save_text" || kind === "agent") && (
          <>
            <label>
              {t("Save in project")}
              <Select
                value={text("project_id")}
                onValueChange={(nextValue) => update("project_id", nextValue)}
              >
                <option value="">{t("Choose a project")}</option>
                {projects
                  .filter((p) => !p.archived)
                  .map((p) => (
                    <option value={p.id} key={p.id}>
                      {p.name}
                    </option>
                  ))}
              </Select>
            </label>
            <button className="text-button" onClick={onNewProject}>
              {t("+ New project")}
            </button>
          </>
        )}
        {kind === "save_text" && (
          <label>
            {t("File name prefix")}
            <input
              value={text("filename")}
              maxLength={60}
              pattern="[a-zA-Z0-9_-]+"
              onChange={(e) => update("filename", e.target.value)}
            />
            <span className="field-hint">
              {t(
                "Letters, numbers, dashes, and underscores. Each result gets its own numbered .md file.",
              )}
            </span>
          </label>
        )}
        {kind === "generate" && (
          <>
            <label>
              {t("Base model")}
              <Select
                value={text("model_id")}
                onValueChange={(nextValue) =>
                  onConfig({ ...c, model_id: nextValue, lora_id: null })
                }
              >
                <option value="">{t("Choose a model")}</option>
                {models
                  .filter((m) => m.kind === "model")
                  .map((m) => (
                    <option value={m.id} key={m.id}>
                      {m.name}
                    </option>
                  ))}
              </Select>
            </label>
            <label>
              {t("Images per prompt")}
              <Select
                value={Number(c.count || 1)}
                onValueChange={(nextValue) =>
                  update("count", Number(nextValue))
                }
              >
                {[1, 2, 3, 4].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </Select>
            </label>
            <label>
              {t("Quality")}
              <Select
                value={text("quality")}
                onValueChange={(nextValue) => update("quality", nextValue)}
              >
                <option value="quick">{t("Quick")}</option>
                <option value="balanced">{t("Balanced")}</option>
                <option value="best">{t("Best")}</option>
              </Select>
            </label>
            <label>
              {t("Shape")}
              <Select
                value={text("aspect")}
                onValueChange={(nextValue) => update("aspect", nextValue)}
              >
                <option value="square">{t("Square")}</option>
                <option value="landscape">{t("Landscape")}</option>
                <option value="portrait">{t("Portrait")}</option>
              </Select>
            </label>
            <details>
              <summary>{t("More options")}</summary>
              <label>
                {t("Negative prompt")}
                <textarea
                  rows={3}
                  value={text("negative_prompt")}
                  onChange={(e) => update("negative_prompt", e.target.value)}
                />
              </label>
              <label>
                {t("Seed")}
                <input
                  type="number"
                  min={0}
                  max={4294967295}
                  placeholder={t("Random")}
                  value={text("seed")}
                  onChange={(e) =>
                    update(
                      "seed",
                      e.target.value === "" ? null : Number(e.target.value),
                    )
                  }
                />
              </label>
              <label>
                {t("LoRA")}
                <Select
                  value={text("lora_id")}
                  onValueChange={(nextValue) =>
                    update("lora_id", nextValue || null)
                  }
                >
                  <option value="">{t("None")}</option>
                  {models
                    .filter(
                      (m) =>
                        m.kind === "lora" &&
                        m.family ===
                          models.find((base) => base.id === c.model_id)
                            ?.family &&
                        (!m.base_model_id || m.base_model_id === c.model_id),
                    )
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                </Select>
              </label>
              {c.lora_id && (
                <label>
                  {t("LoRA strength")}
                  <input
                    type="number"
                    min={0}
                    max={2}
                    step={0.1}
                    value={Number(c.lora_strength ?? 0.8)}
                    onChange={(e) =>
                      update("lora_strength", Number(e.target.value))
                    }
                  />
                </label>
              )}
            </details>
          </>
        )}
        {kind === "favorites" && (
          <label className="check-option">
            <input
              type="checkbox"
              checked={c.favorite !== false}
              onChange={(e) => update("favorite", e.target.checked)}
            />
            {t("Mark as favorite")}
          </label>
        )}
        {kind === "labels" && (
          <div className="inspector-note">
            {t(
              "Automatic detection is ready. Custom labels and collections are preserved.",
            )}
          </div>
        )}
      </div>
      <div className="flow-connections">
        <h4>{t("Next steps")}</h4>
        {edges
          .filter((e) => e.source === node.id)
          .map((e) => (
            <div className="connection-row" key={e.id}>
              <ArrowRight size={14} />
              <span>
                {catalog[nodes.find((n) => n.id === e.target)!.data.kind].title}
              </span>
              <button
                className="icon-button"
                aria-label={t("Disconnect {value0}", {
                  value0:
                    catalog[nodes.find((n) => n.id === e.target)!.data.kind]
                      .title,
                })}
                onClick={() => onDisconnect(e.id)}
              >
                <X size={14} />
              </button>
            </div>
          ))}
        {choices.length > 0 && (
          <>
            <Select
              aria-label={t("Connect to")}
              value={selectedTarget}
              onValueChange={(nextValue) => setTarget(nextValue)}
            >
              {choices.map((n) => (
                <option key={n.id} value={n.id}>
                  {catalog[n.data.kind].title}
                </option>
              ))}
            </Select>
            <button
              className="button secondary"
              onClick={() => onConnect(node.id, selectedTarget)}
            >
              <ArrowRight size={15} />
              {t("Connect step")}
            </button>
          </>
        )}
        <p className="field-hint">
          {t("You can also drag between the dots on the canvas.")}
        </p>
      </div>
    </aside>
  );
}
