import { useState } from "react";
import { FileText, X } from "lucide-react";
import { t } from "../../shared/i18n";

export type DocumentDraft = { project_id: string; document_ids: string[] };
export function readDocumentDraft(chatId: string): DocumentDraft | null {
  try {
    const value = JSON.parse(
      sessionStorage.getItem(`servus.chat.sources.${chatId}`) || "null",
    );
    return value &&
      typeof value.project_id === "string" &&
      Array.isArray(value.document_ids) &&
      value.document_ids.every((id: unknown) => typeof id === "string")
      ? value
      : null;
  } catch {
    return null;
  }
}
export function saveDocumentDraft(chatId: string, value: DocumentDraft) {
  sessionStorage.setItem(
    `servus.chat.sources.${chatId}`,
    JSON.stringify(value),
  );
}
export function DocumentDraftNotice({ chatId }: { chatId: string }) {
  const [sources, setSources] = useState(() => readDocumentDraft(chatId));
  if (!sources?.document_ids.length) return null;
  return (
    <div className="chat-document-draft">
      <FileText size={14} />
      <span>
        {t("Selected document sources")}: {sources.document_ids.length}
      </span>
      <button
        className="icon-button"
        aria-label={t("Remove document sources")}
        onClick={() => {
          sessionStorage.removeItem(`servus.chat.sources.${chatId}`);
          setSources(null);
        }}
      >
        <X size={14} />
      </button>
    </div>
  );
}
