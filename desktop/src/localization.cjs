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
  /** The window that build/update-window.cs shows while a new version is put in place. */
  updating() {
    return [this.t("Updating Servus"), this.t("It opens by itself soon.")];
  }
  startup() {
    return {
      "Opening…": this.t("Opening…"),
      "The first start takes a little longer.": this.t(
        "The first start takes a little longer.",
      ),
      "Try again": this.t("Try again"),
      "Show the log files": this.t("Show the log files"),
    };
  }
}
module.exports = { Localization, localeCode };
