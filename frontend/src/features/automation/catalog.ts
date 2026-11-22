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
    title: t("Prompt list"),
    icon: Text,
    input: "",
    output: "prompts",
    description: t("Start with a list of ideas, one prompt per line."),
  },
  template: {
    title: t("Prompt template"),
    icon: Braces,
    input: "prompts",
    output: "prompts",
    description: t(
      "Wrap each incoming prompt in reusable instructions. Use {input} for the original text.",
    ),
  },
  text: {
    title: t("Write with a model"),
    icon: MessageSquare,
    input: "prompts",
    output: "prompts",
    description: t(
      "Ask a local text model to write, summarize, or improve each prompt. Replies are isolated from chats and assistant tools.",
    ),
  },
  save_text: {
    title: t("Save text to project"),
    icon: FileText,
    input: "prompts",
    output: "prompts",
    description: t(
      "Save each incoming text as a readable Markdown file in your project's run folder.",
    ),
  },
  generate: {
    title: t("Generate images"),
    icon: Sparkles,
    input: "prompts",
    output: "images",
    description: t("Generate each prompt and save the images in a project."),
  },
  favorites: {
    title: t("Favorite images"),
    icon: Heart,
    input: "images",
    output: "images",
    description: t("Mark the incoming images as favorites in their project."),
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
    description: t(
      "Prepare source code, run it in an isolated workspace, and save its output to your project.",
    ),
    path: t("Code → Workspace → Text file"),
    kinds: ["prompts", "workspace", "save_text"],
  },
  agent: {
    name: t("Work with an agent"),
    description: t(
      "Give an enabled agent a task and save its answer. Its existing permissions stay in control.",
    ),
    path: t("Task → Agent → Text file"),
    kinds: ["prompts", "agent", "save_text"],
  },
  organize: {
    name: t("Organize my models"),
    description: t(
      "Read metadata, label every image model, and build smart collections.",
    ),
    path: t("Library → Labels → Groups"),
    kinds: ["models", "labels", "groups"],
  },
  generate: {
    name: t("Generate a batch"),
    description: t(
      "Turn a list of prompts into images and favorite the results.",
    ),
    path: t("Prompts → Images → Favorites"),
    kinds: ["prompts", "generate", "favorites"],
  },
  write: {
    name: t("Write and save"),
    description: t(
      "Apply reusable instructions to a list of ideas, write with a local model, and save Markdown files.",
    ),
    path: t("Prompts → Template → Text → Files"),
    kinds: ["prompts", "template", "text", "save_text"],
  },
  improve: {
    name: t("Improve image prompts"),
    description: t(
      "Have a text model expand each idea before image generation. Every reply is kept with the run.",
    ),
    path: t("Prompts → Text → Images"),
    kinds: ["prompts", "text", "generate"],
  },
} satisfies Record<
  string,
  { name: string; description: string; path: string; kinds: Kind[] }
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
    return c.agent_id
      ? t("Configured agent · bounded task")
      : t("Choose an enabled agent");
  if (kind === "workspace")
    return c.workspace_id
      ? t("{value0} · isolated execution", {
          value0: String(c.filename || "task.py"),
        })
      : t("Choose a project workspace");
  if (kind === "template")
    return String(c.template || t("Add reusable instructions"));
  if (kind === "text")
    return c.model_id
      ? t("Local model · up to {value0} tokens", {
          value0:
            typeof c.max_tokens === "number"
              ? c.max_tokens
              : String(c.max_tokens ?? ""),
        })
      : t("Choose a text model");
  if (kind === "save_text")
    return c.project_id
      ? t("{value0} · Markdown files", {
          value0: String(c.filename || "result"),
        })
      : t("Choose a project");
  if (kind === "models")
    return Array.isArray(c.ids) && c.ids.length
      ? t("{value0} selected models", { value0: c.ids.length })
      : t("All installed models");
  if (kind === "prompts")
    return t("{value0} prompts · one per line", {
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
    return t("{value0} per prompt · {value1}", {
      value0: typeof c.count === "number" ? c.count : String(c.count || 1),
      value1: String(c.quality || "quick"),
    });
  if (kind === "favorites")
    return c.favorite === false
      ? t("Remove from favorites")
      : t("Keep your new images close");
  return t("Detect properties & publisher tags");
}
