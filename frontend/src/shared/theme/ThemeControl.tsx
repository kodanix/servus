import { t } from "../i18n";
import { Monitor, Moon, Sun } from "lucide-react";
import { Select } from "../ui/Select";
import { useTheme, type Theme } from "./theme";
import "./theme.css";

export function ThemeControl() {
  const { theme, setTheme } = useTheme();
  const Icon = theme === "system" ? Monitor : theme === "light" ? Sun : Moon;
  return (
    <div className="theme-control">
      <Icon size={16} aria-hidden="true" />
      <Select
        aria-label={t("Appearance")}
        title={t("Appearance")}
        value={theme}
        onValueChange={(value) => setTheme(value as Theme)}
      >
        <option value="dark">{t("Dark theme")}</option>
        <option value="light">{t("Light theme")}</option>
        <option value="system">{t("Use system theme")}</option>
      </Select>
    </div>
  );
}
