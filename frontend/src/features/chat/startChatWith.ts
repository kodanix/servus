import {
  readJsonPreference,
  readPreference,
  writeJsonPreference,
} from "../../shared/lib/preferences";
import type { FileRecord } from "../files/api";
import { chatApi } from "./api";
import { selectChat } from "./selectedChat";

const ATTACHED = "servus.chat.attached";

/** Files another page put into a chat's next message, by chat. */
export function attachedFiles(chatId: string): FileRecord[] {
  return (
    readJsonPreference<Record<string, FileRecord[]>>(
      ATTACHED,
      {},
      (value): value is Record<string, FileRecord[]> =>
        value !== null && typeof value === "object" && !Array.isArray(value),
    )[chatId] || []
  );
}
export function forgetAttachedFiles(chatId: string) {
  if (attachedFiles(chatId).length) writeJsonPreference(ATTACHED, {});
}

/** Opens a new chat with words and files already in the message box. */
export async function startChatWith(prompt: string, files: FileRecord[] = []) {
  const model = readPreference("servus.text.model");
  const created = await chatApi
    .request("/text/chats", { model_id: model || null })
    .catch(() => chatApi.request("/text/chats", { model_id: null }));
  const drafts = readJsonPreference<Record<string, string>>(
    "servus.text.drafts",
    {},
    (value): value is Record<string, string> =>
      value !== null && typeof value === "object" && !Array.isArray(value),
  );
  if (prompt)
    writeJsonPreference("servus.text.drafts", {
      ...drafts,
      [created.id]: prompt,
    });
  if (files.length) writeJsonPreference(ATTACHED, { [created.id]: files });
  selectChat(created.id);
}
