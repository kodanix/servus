import { getLocale, t } from "../../../shared/i18n";
import { formatBytes as bytes } from "../../../shared/lib/format";
import type { CatalogModel } from "./types";
export const sizeOf = (model: CatalogModel) =>
  model.download_bytes ?? model.weight_bytes;
export const size = (value: number | null) =>
  value === null ? t("Not reported") : bytes(value);
export const number = (value: number) =>
  new Intl.NumberFormat(getLocale(), {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
