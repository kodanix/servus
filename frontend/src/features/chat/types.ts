import type {
  AssistantContextResponse,
  ChatMessageResponse,
  ChatResponse,
  TextModelResponse,
} from "../../shared/api/generated";
import type { FileRecord } from "../files/api";
export type TextModel = Pick<TextModelResponse, "id" | "name" | "path"> & {
  family: string;
  size_bytes: number | null;
  license: string;
  source: string;
  repo: string | null;
  execution?: "provider";
  provider_name?: string;
  has_key?: boolean;
  context_window?: number | null;
  max_output_tokens?: number | null;
  tools_supported?: boolean;
  temperature_supported?: boolean;
  backend?: string | null;
  format?: string | null;
  runtime_config?: {
    context_window: number;
    gpu_layers: number;
    threads: number;
  } | null;
};
export type ContextSource = { id: string; title: string; turns?: number };
export type ChatAttachment = {
  id: string;
  name: string;
  url: string;
  text: string;
  interpretation: "ocr";
};
export type Message = Pick<
  ChatMessageResponse,
  "id" | "content" | "status" | "created_at"
> & {
  role: "user" | "assistant";
  model_name?: string;
  job_id?: string;
  error?: string;
  context_sources?: ContextSource[];
  omitted_turns?: number;
  input_tokens?: number;
  output_tokens?: number;
  seconds?: number;
  finish_reason?: string;
  step_limit?: number;
  assistant_mode?: boolean;
  assistant_context?: AssistantContextResponse | null;
  actions?: ToolAction[];
  attachments?: ChatAttachment[];
  files?: FileRecord[];
  document_sources?: {
    citation: string;
    document_id: string;
    name: string;
    locator: string;
    text: string;
    source_url?: string;
  }[];
  prompt_cached_tokens?: number;
  prompt_processed_tokens?: number;
  skills?: ChatMessageResponse["skills"];
};
export type Chat = Pick<
  ChatResponse,
  | "id"
  | "title"
  | "system_prompt"
  | "temperature"
  | "max_tokens"
  | "context_window"
  | "archived"
  | "updated_at"
> & {
  context_mode?: "auto" | "manual";
  context_preference?: "balanced" | "speed";
  context_target?: number;
  context_limit?: number | null;
  auto_compact?: boolean;
  memory_reserve_mb?: number;
  assistant_max_steps?: number;
  assistant_max_seconds?: number;
  skill_ids?: string[];
  mcp_tools?: string[];
  assistant_enabled?: boolean;
  model_id: string | null;
  workspace_id?: string | null;
  web_project_id?: string | null;
  messages: Message[];
  context_chat_ids: string[];
  folder: string;
};
export type ToolAction = {
  id: string;
  tool: string;
  arguments: Record<string, unknown>;
  status: string;
  result?: unknown;
  error?: string;
  job_id?: string;
  reused?: boolean;
};
export type AssistantStatus = {
  mcp_enabled: boolean;
  has_token: boolean;
  default_repo: string;
  default_model_id: string | null;
  default_model_size_gb: number;
  tool_count: number;
};
export type Approval = {
  id: string;
  project_id: string;
  status: string;
  actor: { source: string; chat_id?: string; message_id?: string };
  preview: { name: string; folder: string; preserved_models: string[] };
};
export type ChatSummary = Omit<Chat, "messages"> & {
  message_count: number;
  preview: string;
  active: boolean;
};
export const activeReply = (chat: Chat | null) =>
  chat?.messages.find(
    (m) => m.role === "assistant" && ["queued", "running"].includes(m.status),
  );
