import { t } from "../../shared/i18n";
export const presets = [
  {
    name: t("Quick try"),
    detail: t("Check your dataset"),
    steps: 100,
    rank: 4,
  },
  {
    name: t("Balanced"),
    detail: t("A useful starting point"),
    steps: 500,
    rank: 8,
  },
  {
    name: t("Longer run"),
    detail: t("More time to learn"),
    steps: 1000,
    rank: 16,
  },
];
