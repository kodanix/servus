import { languages, setLocaleData, t } from "./index";
import { readPreference } from "../lib/preferences";

const loaders = import.meta.glob<{ default: Record<string, string> }>(
  "./locales/*.json",
);
export async function initializeLocale() {
  let saved = readPreference("servus.language");
  if (!saved && window.servusDesktop) {
    try {
      saved = (await window.servusDesktop.status()).language || "";
    } catch {
      /* English remains available. */
    }
  }
  const choice = languages.find((item) => item.code === saved) || languages[0];
  let messages: Record<string, string> = {};
  if (choice.code !== "en") {
    try {
      messages = (await loaders[`./locales/${choice.code}.json`]()).default;
    } catch {
      /* Missing catalogs keep the original English labels usable. */
    }
  }
  setLocaleData(choice.code, messages);
  document.title = t("Servus — your local model workspace");
  void window.servusDesktop?.setLanguage?.(choice.code).catch(() => {});
  document.documentElement.lang = choice.code;
  document.documentElement.dir = choice.dir;
}
