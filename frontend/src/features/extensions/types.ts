import { t } from "../../shared/i18n";
export type Model = { id: string; name: string; type: string };
export type Skill = {
  id?: string;
  name: string;
  description: string;
  group?: string;
  tags?: string[];
  updated_at?: string;
  content: string;
  enabled: boolean;
  model_ids: string[];
  path?: string;
  source?: string;
  revision?: string;
  license?: string;
};
export type Tool = {
  name: string;
  description?: string;
  inputSchema: object;
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean };
};
export type Connection = {
  id?: string;
  name: string;
  description: string;
  group?: string;
  tags?: string[];
  updated_at?: string;
  transport: "http" | "stdio" | "sandbox";
  workspace_id?: string | null;
  url: string;
  command: string;
  args: string[];
  cwd: string | null;
  token_env: string;
  enabled: boolean;
  model_ids: string[];
  allowed_tools: string[];
  confirmation_tools: string[];
  tools?: Tool[];
  path?: string;
  checked_at?: string;
  source?: string;
  revision?: string;
};
export type Approval = {
  id: string;
  server: string;
  tool: string;
  arguments: object;
  status: string;
  expires_at: string;
  result?: object;
};
export type Event = {
  id: string;
  created_at: string;
  tool: string;
  status: string;
  arguments: object;
};
export type Catalog = {
  skills: Skill[];
  connections: Connection[];
  models: Model[];
  approvals: Approval[];
  events: Event[];
};
export const emptySkill: Skill = {
  name: "",
  group: "",
  tags: [],
  description: "",
  content: "# Instructions\n\nDescribe how this model should help.",
  enabled: false,
  model_ids: [],
};
export const emptyConnection: Connection = {
  name: "",
  group: "",
  tags: [],
  description: "",
  transport: "http",
  url: "http://127.0.0.1:8000/mcp/",
  command: "",
  args: [],
  cwd: null,
  token_env: "",
  enabled: false,
  model_ids: [],
  allowed_tools: [],
  confirmation_tools: [],
};
export const toggle = (values: string[], value: string) =>
  values.includes(value)
    ? values.filter((v) => v !== value)
    : [...values, value];
export const skillBody = (s: Skill) => ({
  name: s.name,
  group: s.group || "",
  tags: s.tags || [],
  description: s.description,
  content: s.content,
  enabled: s.enabled,
  model_ids: s.model_ids,
});
export const connectionBody = (c: Connection) => ({
  name: c.name,
  group: c.group || "",
  tags: c.tags || [],
  description: c.description,
  transport: c.transport,
  workspace_id: c.workspace_id || null,
  url: c.url,
  command: c.command,
  args: c.args,
  cwd: c.cwd,
  token_env: c.token_env,
  enabled: c.enabled,
  model_ids: c.model_ids,
  allowed_tools: c.allowed_tools,
  confirmation_tools: c.confirmation_tools,
});

export type ExtensionKind = "skills" | "connections";
export type SelectedExtension = {
  kind: ExtensionKind;
  item: Skill | Connection;
};
export type DeletionPreview = {
  id: string;
  kind: ExtensionKind;
  name: string;
  paths: string[];
  model_count: number;
  description: string;
  preserved: string;
};
const bundledGuide = (item: Skill | Connection) =>
  item.id === "servus-guide" && item.source === "Bundled with Servus";
export const extensionName = (item: Skill | Connection) =>
  bundledGuide(item) && item.name === "Servus guide"
    ? t("Servus guide")
    : item.name;
export const extensionDescription = (item: Skill | Connection) =>
  bundledGuide(item) &&
  item.description ===
    "Choose models, understand settings and get things done in Servus."
    ? t("Choose models, understand settings and get things done in Servus.")
    : item.description;
export const groupName = (item: Skill | Connection) =>
  bundledGuide(item) && item.group === "Getting started"
    ? t("Getting started")
    : item.group?.trim() || t("Ungrouped");

export const chatModelsFor = (skill: Skill, models: Model[]) =>
  models.filter(
    (model) =>
      skill.model_ids.includes(model.id) &&
      ["text_model", "provider"].includes(model.type),
  );

export function extensionReadiness(
  item: Skill | Connection,
  kind: ExtensionKind,
  models: Model[],
) {
  if (!item.enabled)
    return {
      ready: false,
      label: t("Switched off"),
      detail: t("Enable when you want to use it."),
    };
  const assigned = models.filter((model) => item.model_ids.includes(model.id));
  if (!assigned.length)
    return {
      ready: false,
      label: t("Needs a model"),
      detail: t("Assign an installed model to use this extension."),
    };
  if (kind === "connections" && !(item as Connection).allowed_tools.length)
    return {
      ready: false,
      label: t("Needs tools"),
      detail: t("Discover tools and choose which ones the model can use."),
    };
  if (kind === "skills" && !chatModelsFor(item as Skill, models).length)
    return {
      ready: false,
      label: t("Planning guidance"),
      detail: t(
        "Assigned to image models. Add a chat model to try these instructions in Chat.",
      ),
    };
  if (
    kind === "connections" &&
    !assigned.some((model) => ["text_model", "provider"].includes(model.type))
  )
    return {
      ready: false,
      label: t("Needs a chat model"),
      detail: t(
        "Assign a local or API chat model to use these tools in Assistant mode.",
      ),
    };
  return {
    ready: true,
    label:
      kind === "skills" ? t("Ready for Chat") : t("Ready for Assistant mode"),
    detail:
      kind === "skills"
        ? t("Included in new replies from the assigned chat models.")
        : t("Available to assigned models when Assistant mode is on."),
  };
}

export const confirmationRequired = (tool: Tool, connection: Connection) =>
  connection.confirmation_tools.includes(tool.name) ||
  tool.annotations?.destructiveHint === true ||
  /(^|[_\-.])(delete|remove|destroy|purge|drop|erase|unlink|truncate|rm)([_\-.]|$)/i.test(
    tool.name.replace(/([a-z])([A-Z])/g, "$1_$2"),
  );
