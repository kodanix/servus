import { t } from "./index";
import sources from "./server-templates.json";

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const templates = sources
  .map((source) => {
    const names = [...source.matchAll(/\{(\w+)\}/g)].map((match) => match[1]);
    const parts = source.split(/\{\w+\}/);
    return {
      source,
      names,
      prefix: parts[0],
      pattern: new RegExp("^" + parts.map(escape).join("(.+?)") + "$"),
    };
  })
  .sort((a, b) => b.source.length - a.source.length);

/** Only for application status/errors; never pass chat output or document contents. */
export function serverText(source: string | null | undefined): string {
  if (!source) return "";
  const exact = t(source);
  if (exact !== source || source.length > 4000) return exact;
  for (const template of templates) {
    if (!source.startsWith(template.prefix)) continue;
    const match = template.pattern.exec(source);
    if (match)
      return t(
        template.source,
        Object.fromEntries(
          template.names.map((name, index) => [name, match[index + 1]]),
        ),
      );
  }
  return source;
}
