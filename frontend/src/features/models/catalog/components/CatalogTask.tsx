import { t } from "../../../../shared/i18n";
import {
  AudioLines,
  Box,
  Braces,
  FileText,
  Image,
  Languages,
  MessageSquare,
  Mic,
  ScanEye,
  Video,
  type LucideIcon,
} from "lucide-react";

const appearances: Record<string, { icon: LucideIcon; color: string }> = {
  "text-generation": { icon: MessageSquare, color: "blue" },
  "text-to-image": { icon: Image, color: "amber" },
  "text-to-speech": { icon: AudioLines, color: "teal" },
  "automatic-speech-recognition": { icon: Mic, color: "cyan" },
  "sentence-similarity": { icon: Braces, color: "violet" },
  "image-text-to-text": { icon: ScanEye, color: "green" },
  "text-to-video": { icon: Video, color: "orange" },
  "image-classification": { icon: ScanEye, color: "amber" },
  translation: { icon: Languages, color: "cyan" },
  summarization: { icon: FileText, color: "blue" },
};

export const taskAppearance = (task: string) =>
  appearances[task] || { icon: Box, color: "muted" };

export function CatalogTask({ task, label }: { task: string; label: string }) {
  const { icon: Icon, color } = taskAppearance(task);
  return (
    <span className={`catalog-task task-${color}`}>
      <Icon size={16} aria-hidden="true" />
      {t(label)}
    </span>
  );
}
