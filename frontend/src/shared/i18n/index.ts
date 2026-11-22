export const languages = [
  { code: "en", name: "English", dir: "ltr" },
  { code: "zh", name: "中文", dir: "ltr" },
  { code: "hi", name: "हिन्दी", dir: "ltr" },
  { code: "es", name: "Español", dir: "ltr" },
  { code: "fr", name: "Français", dir: "ltr" },
  { code: "ar", name: "العربية", dir: "rtl" },
  { code: "bn", name: "বাংলা", dir: "ltr" },
  { code: "pt", name: "Português", dir: "ltr" },
  { code: "ru", name: "Русский", dir: "ltr" },
  { code: "ur", name: "اردو", dir: "rtl" },
  { code: "hu", name: "Magyar", dir: "ltr" },
] as const;
export type Locale = (typeof languages)[number]["code"];
let locale: Locale = "en";
let catalog: Record<string, string> = {};
export const getLocale = () => locale;

export function setLocaleData(code: Locale, messages: Record<string, string>) {
  locale = code;
  catalog = messages;
}

export function changeLocale(next: string) {
  if (!languages.some((item) => item.code === next) || next === locale) return;
  localStorage.setItem("servus.language", next);
  // Drafts save on every input event; jobs continue in the backend during reload.
  Promise.resolve(window.servusDesktop?.setLanguage?.(next))
    .catch(() => {})
    .finally(() => window.location.reload());
}

export function t(
  source: string,
  values: Record<string, string | number | null | undefined> = {},
): string {
  const translated = catalog[source] || source;
  return translated.replace(
    /\{([A-Za-z_][A-Za-z_0-9]*)\}/g,
    (match, key: string) =>
      !(key in values)
        ? match
        : values[key] == null
          ? ""
          : typeof values[key] === "number"
            ? new Intl.NumberFormat(locale).format(values[key])
            : String(values[key]),
  );
}

export function number(value: number, options?: Intl.NumberFormatOptions) {
  return new Intl.NumberFormat(locale, options).format(value);
}

export function matchesSettings(query: string, terms: string[]) {
  const normalize = (value: string) =>
    value.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase(locale);
  const haystack = normalize(
    terms.flatMap((term) => [term, t(term)]).join(" "),
  );
  return normalize(query)
    .split(/\s+/)
    .every((word) => haystack.includes(word));
}
