import {
  FileAudio,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileType2,
  Presentation,
  type LucideIcon,
} from "lucide-react";
import { t } from "../../shared/i18n";
import type { FileKind } from "./api";

/** The colours people already know from their office programs. */
const kinds: Record<FileKind, [LucideIcon, string, () => string]> = {
  spreadsheet: [FileSpreadsheet, "green", () => t("Spreadsheet")],
  document: [FileText, "blue", () => t("Document")],
  presentation: [Presentation, "orange", () => t("Presentation")],
  pdf: [FileType2, "rose", () => t("PDF")],
  image: [FileImage, "violet", () => t("Picture")],
  audio: [FileAudio, "orange", () => t("Sound")],
  text: [FileCode2, "teal", () => t("Text")],
};
export const fileKindLabel = (kind: FileKind) =>
  (kinds[kind] || kinds.text)[2]();

export function FileIcon({
  kind,
  size = 22,
}: {
  kind: FileKind;
  size?: number;
}) {
  const [Icon, tone] = kinds[kind] || kinds.text;
  return (
    <span className="file-icon" data-tone={tone} aria-hidden="true">
      <Icon size={size} strokeWidth={1.7} />
    </span>
  );
}
export function kindOfName(name: string): FileKind {
  const ending = name.split(".").pop()?.toLowerCase() || "";
  if (["xlsx", "csv", "tsv"].includes(ending)) return "spreadsheet";
  if (ending === "docx") return "document";
  if (ending === "pptx") return "presentation";
  if (ending === "pdf") return "pdf";
  if (["png", "jpg", "jpeg", "webp", "gif"].includes(ending)) return "image";
  if (["mp3", "wav", "m4a", "ogg", "opus", "flac"].includes(ending))
    return "audio";
  return "text";
}
