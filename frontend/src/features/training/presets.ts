import { t } from "../../shared/i18n";
export const presets = [
  {
    name: t("A little"),
    detail: t("To see if it works"),
    steps: 100,
    rank: 4,
  },
  {
    name: t("Normal"),
    detail: t("Good for most things"),
    steps: 500,
    rank: 8,
  },
  {
    name: t("A lot"),
    detail: t("Best result, takes longest"),
    steps: 1000,
    rank: 16,
  },
];
