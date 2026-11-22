import { t } from "../../shared/i18n";
import { useRef, useState } from "react";
import type { ChatAttachment } from "./types";

export function useImageDrafts(key: string, setError: (value: string) => void) {
  const [drafts, setDrafts] = useState<Record<string, File[]>>({});
  const uploaded = useRef(new WeakMap<File, { chat: string; id: string }>());
  const images = drafts[key] || [];
  function addImages(files: File[]) {
    if (
      files.some(
        (file) =>
          !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
          file.size > 10 * 1024 * 1024,
      )
    ) {
      setError(t("Choose PNG, JPEG or WebP images, up to 10 MB each."));
      return;
    }
    if (images.length + files.length > 4) {
      setError(t("Attach up to four screenshots per message."));
      return;
    }
    setDrafts((current) => ({
      ...current,
      [key]: [...(current[key] || []), ...files],
    }));
  }
  function removeImage(index: number) {
    setDrafts((current) => ({
      ...current,
      [key]: (current[key] || []).filter((_, i) => i !== index),
    }));
  }
  function moveImages(from: string, to: string) {
    setDrafts((current) => ({
      ...current,
      [to]: current[from] || [],
      [from]: [],
    }));
  }
  function clearImages(at: string) {
    setDrafts((current) => ({ ...current, [at]: [] }));
  }
  async function uploadImages(chat: string, files: File[]) {
    const ids: string[] = [];
    for (const file of files) {
      const previous = uploaded.current.get(file);
      if (previous?.chat === chat) {
        ids.push(previous.id);
        continue;
      }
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
            : t("Could not read this screenshot. Try another image."),
        );
      }
      const attachment: ChatAttachment = await response.json();
      uploaded.current.set(file, { chat, id: attachment.id });
      ids.push(attachment.id);
    }
    return ids;
  }
  return {
    images,
    addImages,
    removeImage,
    moveImages,
    clearImages,
    uploadImages,
  };
}
