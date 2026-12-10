import { number, t } from "../i18n";
/** Binary sizes with the familiar KB/MB/GB labels, matching what Windows shows for files. */
export function formatBytes(
  value: number | null | undefined,
  unknown = t("Not reported"),
): string {
  if (value == null || !Number.isFinite(value)) return t(unknown);
  if (value < 1024) return `${number(value)} B`;
  const index = Math.min(4, Math.floor(Math.log(value) / Math.log(1024)));
  const digits = index > 1 ? 2 : 1;
  return `${number(value / 1024 ** index, { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false })} ${["B", "KB", "MB", "GB", "TB"][index]}`;
}
