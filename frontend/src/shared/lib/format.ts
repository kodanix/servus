import { number, t } from "../i18n";
export function formatBytes(
  value: number | null | undefined,
  unknown = t("Not reported"),
): string {
  if (value == null || !Number.isFinite(value)) return t(unknown);
  if (value < 1024) return `${number(value)} B`;
  const index = Math.min(4, Math.floor(Math.log(value) / Math.log(1024)));
  const digits = index > 1 ? 2 : 1;
  return `${number(value / 1024 ** index, { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false })} ${["B", "KiB", "MiB", "GiB", "TiB"][index]}`;
}
