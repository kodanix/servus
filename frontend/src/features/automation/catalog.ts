import { t } from "../../shared/i18n";
import {
  Box,
  Braces,
  FileText,
  Filter,
  FolderPlus,
  Folders,
  Heart,
  MessageSquare,
  Sparkles,
  Tag,
  Tags,
  Text,
  Bot,
  Terminal,
} from "lucide-react";
import type { Config, Kind, Workflow } from "./types";

export const catalog = {
  agent: {
    title: t("Run an agent"),
    icon: Bot,
    input: "prompts",
    output: "prompts",
    description: t(
      "Ask an enabled agent to complete each task with its configured skills and allowed tools.",
    ),
  },
  workspace: {
    title: t("Run code in workspace"),
    icon: Terminal,
    input: "prompts",
    output: "prompts",
    description: t(
      "Write incoming source code into a selected isolated workspace, run it, and keep the output and files.",
    ),
  },
  models: {
    title: t("Model library"),
    icon: Box,
    input: "",
    output: "models",
    description: t("Start with the models installed in Servus."),
  },
  filter: {
    title: t("Filter models"),
    icon: Filter,
    input: "models",
    output: "models",
    description: t("Keep only models that match your choices."),
  },
  labels: {
    title: t("Auto-label"),
    icon: Tags,
    input: "models",
    output: "models",
    description: t(
      "Read model files and publisher metadata. Your custom labels are kept.",
    ),
  },
  groups: {
    title: t("Group models"),
    icon: Folders,
    input: "models",
    output: "models",
    description: t("Build smart collections without moving model files."),
  },
  tag: {
    title: t("Add labels"),
    icon: Tag,
    input: "models",
    output: "models",
    description: t("Add your own labels to every incoming model."),
  },
  collection: {
    title: t("Add to collection"),
    icon: FolderPlus,
    input: "models",
    output: "models",
    description: t("Gather incoming models into a named collection."),
  },
  prompts: {
    title: t("List of ideas"),
    icon: Text,
    input: "",
    output: "prompts",
    description: t("One idea on each line."),
  },
  template: {
    title: t("Add instructions"),
    icon: Braces,
    input: "prompts",
    output: "prompts",
    description: t(
      "Puts your instructions around every idea. {input} is the idea.",
    ),
  },
  text: {
    title: t("Write with a model"),
    icon: MessageSquare,
    input: "prompts",
    output: "prompts",
    description: t("A chat model writes something for every idea."),
  },
  save_text: {
    title: t("Save the text"),
    icon: FileText,
    input: "prompts",
    output: "prompts",
    description: t("Saves every text as a file in your project."),
  },
  generate: {
    title: t("Make pictures"),
    icon: Sparkles,
    input: "prompts",
    output: "images",
    description: t("Makes a picture for every idea."),
  },
  favorites: {
    title: t("Mark as favorite"),
    icon: Heart,
    input: "images",
    output: "images",
    description: t("Marks the new pictures as favorites."),
  },
};

export const dimensions = ["architecture", "type", "style", "source"];
export const defaults = (
  kind: Kind,
  project = "",
  model = "",
  textModel = "",
): Config =>
  ({
    agent: { agent_id: "", project_id: project },
    workspace: {
      workspace_id: "",
      project_id: project,
      filename: "task.py",
      argv: ["python", "task.py"],
    },
    models: { ids: [] },
    filter: { family: "", kind: "", source: "", tag: "" },
    labels: {},
    groups: { dimensions: [...dimensions] },
    tag: { labels: [] },
    collection: { name: "" },
    prompts: { prompts: [] },
    template: { template: "{input}" },
    text: {
      model_id: textModel,
      system_prompt: "You are a helpful writing assistant.",
      temperature: 0.7,
      max_tokens: 512,
      context_window: 4096,
    },
    save_text: { project_id: project, filename: "result" },
    generate: {
      project_id: project,
      model_id: model,
      negative_prompt: "",
      aspect: "square",
      quality: "quick",
      count: 1,
      seed: null,
      lora_id: null,
      lora_strength: 0.8,
    },
    favorites: { favorite: true },
  })[kind];

export const templates = {
  code: {
    name: t("Run a small program"),
    description: t("Runs code in a safe place and saves what it prints."),
    kinds: ["prompts", "workspace", "save_text"],
  },
  agent: {
    name: t("Work with an agent"),
    description: t("Gives an agent a task and saves its answer."),
    kinds: ["prompts", "agent", "save_text"],
  },
  organize: {
    name: t("Organize my models"),
    description: t("Labels your picture models and sorts them into groups."),
    kinds: ["models", "labels", "groups"],
  },
  generate: {
    name: t("Many pictures at once"),
    description: t("Turns a list of ideas into pictures."),
    kinds: ["prompts", "generate", "favorites"],
  },
  write: {
    name: t("Write and save"),
    description: t(
      "Writes a text for every idea in your list and saves each one.",
    ),
    kinds: ["prompts", "template", "text", "save_text"],
  },
  improve: {
    name: t("Better pictures from short ideas"),
    description: t(
      "A chat model describes your idea in detail before the picture is made.",
    ),
    kinds: ["prompts", "text", "generate"],
  },
} satisfies Record<
  string,
  { name: string; description: string; kinds: Kind[] }
>;

export function template(
  type: keyof typeof templates,
  project = "",
  model = "",
  textModel = "",
): Workflow {
  const kinds: Kind[] = templates[type].kinds;
  return {
    name: type === "generate" ? t("A batch of ideas") : templates[type].name,
    schema_version: 1,
    dedicated_environment: true,
    nodes: kinds.map((kind, i) => ({
      id: `step${i + 1}`,
      kind,
      position: { x: 60 + i * 300, y: 100 },
      config:
        kind === "text" && type === "improve"
          ? {
              ...defaults(kind, project, model, textModel),
              system_prompt:
                "Expand the user's idea into a clear, detailed image generation prompt. Describe the subject, setting, lighting, composition, and style. Return only the prompt, under 150 words.",
            }
          : defaults(kind, project, model, textModel),
    })),
    edges: kinds.slice(1).map((_, i) => ({
      id: `link${i}`,
      source: `step${i + 1}`,
      target: `step${i + 2}`,
    })),
  };
}

export function summary(kind: Kind, c: Config) {
  if (kind === "agent")
    return c.agent_id ? t("Agent chosen") : t("Choose an enabled agent");
  if (kind === "workspace")
    return c.workspace_id
      ? t("Runs {value0}", {
          value0: String(c.filename || "task.py"),
        })
      : t("Choose a project workspace");
  if (kind === "template")
    return String(c.template || t("Add reusable instructions"));
  if (kind === "text")
    return c.model_id ? t("Model chosen") : t("Choose a text model");
  if (kind === "save_text")
    return c.project_id
      ? t("Saved as {value0}", {
          value0: String(c.filename || "result"),
        })
      : t("Choose a project");
  if (kind === "models")
    return Array.isArray(c.ids) && c.ids.length
      ? t("{value0} selected models", { value0: c.ids.length })
      : t("All installed models");
  if (kind === "prompts")
    return t("{value0} ideas", {
      value0: Array.isArray(c.prompts) ? c.prompts.filter(Boolean).length : 0,
    });
  if (kind === "groups")
    return Array.isArray(c.dimensions)
      ? c.dimensions.join(" · ")
      : t("Smart collections");
  if (kind === "tag")
    return Array.isArray(c.labels) && c.labels.length
      ? c.labels.join(", ")
      : t("Choose your labels");
  if (kind === "collection") return String(c.name || t("Name your collection"));
  if (kind === "filter")
    return (
      [c.family, c.kind, c.source, c.tag].filter(Boolean).join(" · ") ||
      t("All models pass through")
    );
  if (kind === "generate")
    return t("{value0} for every idea, {value1}", {
      value0: typeof c.count === "number" ? c.count : String(c.count || 1),
      value1: String(c.quality || "quick"),
    });
  if (kind === "favorites")
    return c.favorite === false
      ? t("Remove from favorites")
      : t("Keep your new images close");
  return t("Detect properties & publisher tags");
}
