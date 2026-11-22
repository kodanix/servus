const fs = require("node:fs");
const path = require("node:path");

const languages = new Set([
  "en",
  "zh",
  "hi",
  "es",
  "fr",
  "ar",
  "bn",
  "pt",
  "ru",
  "ur",
  "hu",
]);
const localeCode = (value) => {
  const code =
    typeof value === "string" ? value.toLowerCase().split(/[-_]/)[0] : "en";
  return languages.has(code) ? code : "en";
};
class Localization {
  constructor(directory) {
    this.directory = directory;
    this.locale = "en";
    this.messages = {};
  }
  setLocale(value) {
    this.locale = localeCode(value);
    this.messages = {};
    if (this.locale !== "en") {
      try {
        this.messages = JSON.parse(
          fs.readFileSync(
            path.join(this.directory, this.locale + ".json"),
            "utf8",
          ),
        );
      } catch {
        // Keep startup usable if a language file is unavailable.
      }
    }
  }
  t(source) {
    return this.messages[source] || source;
  }
  startup() {
    return Object.fromEntries(
      [
        "Your models. Your workspace.",
        "Welcome to Servus",
        "Opening your workspace…",
        "Try again",
        "Open diagnostics",
        "Your conversations and models stay on this computer.",
      ].map((source) => [source, this.t(source)]),
    );
  }
}
module.exports = { Localization, localeCode };
