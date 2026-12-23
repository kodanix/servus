import { useEffect, useRef, useState } from "react";
import { t } from "../../shared/i18n";
import { filesApi, type FileRecord } from "../files/api";
import { attachedFiles, forgetAttachedFiles } from "./startChatWith";
import type { ChatAttachment } from "./types";

const IMAGES = ["image/png", "image/jpeg", "image/webp"];
const MB = 1024 * 1024;
export const isImage = (file: File) => IMAGES.includes(file.type);

/** What goes along with the next message: pictures, new files, and files already in Servus. */
export function useAttachments(key: string, setError: (value: string) => void) {
  const [drafts, setDrafts] = useState<Record<string, File[]>>({});
  const [saved, setSaved] = useState<FileRecord[]>([]);
  const uploaded = useRef(new WeakMap<File, { chat: string; id: string }>());
  const files = drafts[key] || [];
  useEffect(() => setSaved(attachedFiles(key)), [key]);
  function add(chosen: File[]) {
    if (chosen.some((file) => file.size > (isImage(file) ? 10 : 50) * MB)) {
      setError(t("Pictures can be up to 10 MB and other files up to 50 MB."));
      return;
    }
    const next = [...files, ...chosen];
    if (
      next.filter(isImage).length > 4 ||
      next.filter((file) => !isImage(file)).length + saved.length > 10
    ) {
      setError(t("Add up to 4 pictures and 10 files to one message."));
      return;
    }
    setDrafts((current) => ({ ...current, [key]: next }));
  }
  function remove(index: number) {
    setDrafts((current) => ({
      ...current,
      [key]: (current[key] || []).filter((_, i) => i !== index),
    }));
  }
  function removeSaved(id: string) {
    forgetAttachedFiles(key);
    setSaved((current) => current.filter((file) => file.id !== id));
  }
  function move(from: string, to: string) {
    setDrafts((current) => ({
      ...current,
      [to]: current[from] || [],
      [from]: [],
    }));
  }
  function clear(at: string) {
    forgetAttachedFiles(at);
    if (at === key) setSaved([]);
    setDrafts((current) => ({ ...current, [at]: [] }));
  }
  async function image(chat: string, file: File) {
    const response = await fetch(`/api/text/chats/${chat}/attachments`, {
      method: "POST",
      body: file,
      headers: {
        "X-Servus-Client": "1",
        "X-File-Name": encodeURIComponent(file.name),
        "Content-Type": file.type,
      },
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(
        typeof error.detail === "string"
          ? error.detail
          : t("This picture could not be read. Try another one."),
      );
    }
    return ((await response.json()) as ChatAttachment).id;
  }
  /** Uploads once, even when sending has to be tried again. */
  async function upload(chat: string, chosen: File[]) {
    const attachment_ids: string[] = [];
    const file_ids = saved.map((file) => file.id);
    for (const file of chosen) {
      const target = isImage(file) ? attachment_ids : file_ids;
      const previous = uploaded.current.get(file);
      if (previous?.chat === chat) {
        target.push(previous.id);
        continue;
      }
      const id = isImage(file)
        ? await image(chat, file)
        : (await filesApi.upload(file, chat)).id;
      uploaded.current.set(file, { chat, id });
      target.push(id);
    }
    return { attachment_ids, ...(file_ids.length ? { file_ids } : {}) };
  }
  return { files, saved, add, remove, removeSaved, move, clear, upload };
}
export type Attachments = ReturnType<typeof useAttachments>;
