const fs = require("node:fs/promises");
const path = require("node:path");
const { captureSettings, DEFAULT_CAPTURE } = require("./quick-capture.cjs");
const { localeCode } = require("./localization.cjs");
class Preferences {
  constructor(root) {
    this.file = path.join(root, "desktop-preferences.json");
    this.value = {
      automaticUpdates: true,
      quickCapture: { ...DEFAULT_CAPTURE },
    };
    this.pending = Promise.resolve();
  }
  async load() {
    try {
      const saved = JSON.parse(await fs.readFile(this.file, "utf8"));
      if (!saved || typeof saved !== "object" || Array.isArray(saved))
        return { ...this.value };
      if (typeof saved.automaticUpdates === "boolean")
        this.value.automaticUpdates = saved.automaticUpdates;
      if (typeof saved.language === "string")
        this.value.language = localeCode(saved.language);
      if (saved.quickCapture) {
        try {
          this.value.quickCapture = captureSettings(saved.quickCapture);
        } catch {
          /* Ignore an invalid old preference while preserving update settings. */
        }
      }
    } catch (error) {
      if (error.code !== "ENOENT" && !(error instanceof SyntaxError))
        throw error;
    }
    return { ...this.value };
  }
  async setAutomatic(enabled) {
    if (typeof enabled !== "boolean")
      throw new Error("Choose whether automatic updates are enabled.");
    return this.update({ automaticUpdates: enabled });
  }
  async setQuickCapture(value) {
    return this.update({ quickCapture: captureSettings(value) });
  }
  async setLanguage(value) {
    return this.update({ language: localeCode(value) });
  }
  async update(patch) {
    const operation = this.pending
      .catch(() => {})
      .then(async () => {
        const next = { ...this.value, ...patch };
        await fs.mkdir(path.dirname(this.file), { recursive: true });
        await fs.writeFile(this.file + ".tmp", JSON.stringify(next), {
          mode: 0o600,
        });
        await fs.rename(this.file + ".tmp", this.file);
        this.value = next;
        return { ...next };
      });
    this.pending = operation;
    return operation;
  }
}
module.exports = { Preferences };
