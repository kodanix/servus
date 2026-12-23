const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { Localization, localeCode } = require("../src/localization.cjs");
const { Preferences } = require("../src/preferences.cjs");
const { runInNewContext } = require("node:vm");

test("desktop uses the same catalogs for startup and native dialogs", () => {
  const language = new Localization(
    path.resolve(__dirname, "../../frontend/src/shared/i18n/locales"),
  );
  language.setLocale("hu-HU");
  assert.equal(language.locale, "hu");
  assert.equal(language.t("Choose a folder"), "Válassz mappát");
  assert.equal(language.startup()["Try again"], "Újrapróbálkozás");
  language.setLocale("ar");
  assert.equal(language.t("Quit"), "خروج");
  language.setLocale("../../outside");
  assert.equal(language.locale, "en");
  assert.equal(language.t("Choose a folder"), "Choose a folder");
  assert.equal(localeCode({}), "en");
});

test("language preference survives restart without losing existing desktop settings", async () => {
  const directory = await fs.mkdtemp(
    path.join(os.tmpdir(), "servus-language-"),
  );
  try {
    const preferences = new Preferences(directory);
    await preferences.setAutomatic(false);
    await preferences.setLanguage("pt-BR");
    const restarted = new Preferences(directory);
    await restarted.load();
    assert.equal(restarted.value.language, "pt");
    assert.equal(restarted.value.automaticUpdates, false);
    assert.equal(restarted.value.quickCapture.enabled, false);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("missing locale files keep startup usable in English", () => {
  const language = new Localization(
    path.join(os.tmpdir(), "servus-no-catalogs"),
  );
  language.setLocale("ur");
  assert.equal(language.t("Try again"), "Try again");
  assert.equal(
    language.t("A diagnostic from an external dependency"),
    "A diagnostic from an external dependency",
  );
});

test("startup retry errors keep the selected language and direction", async () => {
  const language = new Localization(
    path.resolve(__dirname, "../../frontend/src/shared/i18n/locales"),
  );
  language.setLocale("ar");
  const elements = new Map();
  const element = (key) => {
    if (!elements.has(key)) elements.set(key, { dataset: {} });
    return elements.get(key);
  };
  const document = {
    documentElement: {},
    querySelector: element,
    getElementById: element,
  };
  const servusDesktop = {
    status: async () => ({ language: "ar", startupLabels: language.startup() }),
    onStatus: () => {},
    retryStartup: async () => {
      throw new Error("Dependency diagnostic");
    },
    openLogs: () => {},
  };
  runInNewContext(
    await fs.readFile(path.join(__dirname, "../src/startup.cjs"), "utf8"),
    { window: { servusDesktop }, document, setTimeout: () => {} },
  );
  await Promise.resolve();
  await element("retry").onclick();
  assert.equal(document.documentElement.lang, "ar");
  assert.equal(document.documentElement.dir, "rtl");
  assert.equal(element("retry").textContent, language.t("Try again"));
  assert.equal(element("message").textContent, "Dependency diagnostic");
  assert.equal(element("scene").dataset.state, "error");
});
