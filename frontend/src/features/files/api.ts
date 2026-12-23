import { api } from "../../shared/api/client";
import { t } from "../../shared/i18n";
import type { Job, Output } from "../../shared/api/types";

export type FileKind =
  | "spreadsheet"
  | "document"
  | "presentation"
  | "pdf"
  | "image"
  | "audio"
  | "text";
export type FileRecord = {
  id: string;
  name: string;
  kind: FileKind;
  size_bytes: number;
  origin: "made" | "added";
  updated_at: string;
  available: boolean;
  /** Its chat was deleted. */
  leftover?: boolean;
};
export type FileContents = FileRecord & {
  tables: { name: string; rows: string[][]; row_count: number }[];
  text: string;
};

export const FILE_TYPES =
  ".xlsx,.csv,.tsv,.docx,.pptx,.pdf,.png,.jpg,.jpeg,.webp,.gif,.mp3,.wav,.m4a,.ogg,.opus,.flac,.txt,.md,.json,.log,.html,.css,.js,.ts,.py,.java,.c,.cpp,.cs,.go,.rs,.sql,.xml,.yaml,.yml,.ini,.toml,.sh,.ps1,.srt,.tex";

export const filesApi = {
  list: () => api<FileRecord[]>("/files"),
  pictures: () => api<Output[]>("/images"),
  preview: (id: string) => api<FileContents>(`/files/${id}/preview`),
  transcribe: (id: string) => api<Job>(`/files/${id}/transcribe`, {}),
  rename: (id: string, name: string) =>
    api<FileRecord>(`/files/${id}`, { name }, "PATCH"),
  open: (id: string) => api(`/files/${id}/open`, {}),
  reveal: (id: string) => api(`/files/${id}/reveal`, {}),
  remove: (id: string) => api(`/files/${id}`, undefined, "DELETE"),
  contentUrl: (id: string, download = false) =>
    `/api/files/${encodeURIComponent(id)}/content${download ? "?download=true" : ""}`,
  upload: async (file: File, chatId?: string) => {
    const response = await fetch(
      `/api/files${chatId ? `?chat_id=${encodeURIComponent(chatId)}` : ""}`,
      {
        method: "POST",
        body: file,
        headers: {
          "X-Servus-Client": "1",
          "X-File-Name": encodeURIComponent(file.name),
          "Content-Type": "application/octet-stream",
        },
      },
    );
    const body = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new Error(
        typeof body.detail === "string"
          ? body.detail
          : t("This file could not be read."),
      );
    return body as FileRecord;
  },
};
