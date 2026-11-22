import { t } from "../../shared/i18n";
import { api } from "../../shared/api/client";
import type {
  ChatMessageResponse,
  ChatResponse,
  ChatSummaryResponse,
  ChatPageResponse,
  ChatUpdatesResponse,
} from "../../shared/api/generated";
import {
  optionalNumber,
  optionalText,
  record,
  text,
} from "../../shared/api/normalize";
import type { Chat, ChatSummary, Message, ToolAction } from "./types";

function message(value: ChatMessageResponse): Message {
  if (value.role !== "user" && value.role !== "assistant")
    throw new Error(
      t("Unsupported message role: {value0}", { value0: value.role }),
    );
  const actions: ToolAction[] = (
    Array.isArray(value.actions) ? value.actions : []
  ).map((item) => {
    const action = record(item);
    return {
      ...action,
      id: text(action.id),
      tool: text(action.tool),
      arguments: record(action.arguments),
      status: text(action.status),
      result: action.result,
      error: optionalText(action.error),
      job_id: optionalText(action.job_id),
      reused: action.reused === true,
    };
  });
  return {
    ...value,
    role: value.role,
    model_name: optionalText(value.model_name),
    job_id: value.job_id ?? undefined,
    error: value.error ?? undefined,
    context_sources: (Array.isArray(value.context_sources)
      ? value.context_sources
      : []
    ).map((item) => {
      const source = record(item);
      return {
        ...source,
        id: text(source.id),
        title: text(source.title),
        turns: optionalNumber(source.turns),
      };
    }),
    omitted_turns: optionalNumber(value.omitted_turns),
    document_sources: (Array.isArray(value.document_sources)
      ? value.document_sources
      : []
    ).flatMap((item) => {
      const source = record(item),
        id = text(source.document_id),
        citation = text(source.citation);
      if (!id || !citation) return [];
      const path = `/api/documents/${encodeURIComponent(id)}/source`;
      let sha256 = text(source.sha256);
      if (!sha256 && typeof source.source_url === "string") {
        try {
          const url = new URL(source.source_url, "http://servus.local");
          if (url.origin === "http://servus.local" && url.pathname === path)
            sha256 = url.searchParams.get("sha256") || "";
        } catch {
          /* Older records can omit a source URL. */
        }
      }
      return [
        {
          citation,
          document_id: id,
          name: text(source.name, id),
          locator: text(source.locator),
          text: text(source.text),
          source_url:
            path + (/^[a-f0-9]{64}$/.test(sha256) ? `?sha256=${sha256}` : ""),
        },
      ];
    }),
    prompt_cached_tokens: optionalNumber(value.prompt_cached_tokens),
    prompt_processed_tokens: optionalNumber(value.prompt_processed_tokens),
    input_tokens: optionalNumber(value.input_tokens),
    output_tokens: optionalNumber(value.output_tokens),
    seconds: optionalNumber(value.seconds),
    finish_reason: optionalText(value.finish_reason),
    step_limit: optionalNumber(value.step_limit),
    assistant_mode: value.assistant_mode === true,
    skills: value.skills ?? [],
    actions,
  };
}
function settings(value: ChatResponse | ChatSummaryResponse) {
  return {
    ...value,
    context_mode:
      value.context_mode === "manual" ? ("manual" as const) : ("auto" as const),
    auto_compact: value.auto_compact !== false,
    model_id: value.model_id ?? null,
    context_chat_ids: value.context_chat_ids ?? [],
    skill_ids: value.skill_ids ?? undefined,
    mcp_tools: value.mcp_tools ?? undefined,
    folder: text(value.folder),
  };
}
export function normalizeChat(value: ChatResponse): Chat {
  return { ...settings(value), messages: value.messages.map(message) };
}
export function normalizeChatSummary(value: ChatSummaryResponse): ChatSummary {
  return {
    ...settings(value),
    message_count: value.message_count,
    preview: value.preview,
    active: value.active,
  };
}
export const chatApi = {
  page: async (query = "", archived = false, cursor?: string) => {
    const params = new URLSearchParams({
      q: query,
      archived: String(archived),
    });
    if (cursor) params.set("cursor", cursor);
    const result = await api<ChatPageResponse>(`/text/chats/page?${params}`);
    return {
      ...result,
      next_cursor: result.next_cursor ?? null,
      items: result.items.map(normalizeChatSummary),
    };
  },
  updates: async (id: string, previous: Chat | null, revision?: string) => {
    const result = await api<ChatUpdatesResponse>(
      `/text/chats/${id}/updates${revision ? "?revision=" + revision : ""}`,
    );
    const byId = new Map(
      previous?.id === id ? previous.messages.map((m) => [m.id, m]) : [],
    );
    for (const raw of result.messages) {
      const next = message(raw),
        old = byId.get(raw.id);
      byId.set(
        raw.id,
        old && JSON.stringify(old) === JSON.stringify(next) ? old : next,
      );
    }
    const messages = result.order.map((key) => {
      const item = byId.get(key);
      if (!item)
        throw new Error(t("Conversation changed. Reopen it to refresh."));
      return item;
    });
    return {
      revision: result.revision,
      chat: {
        ...settings({ ...result.settings, messages: [] }),
        messages,
      } as Chat,
    };
  },
  list: async () =>
    (await api<ChatSummaryResponse[]>("/text/chats")).map(normalizeChatSummary),
  request: async (
    path: string,
    body?: unknown,
    method?: string,
    signal?: AbortSignal,
  ) => normalizeChat(await api<ChatResponse>(path, body, method, signal)),
};
