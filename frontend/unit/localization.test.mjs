import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { loadSource } from "./load-source.mjs";

const i18n = loadSource("shared/i18n/index.ts");
const catalog = (code) =>
  JSON.parse(
    readFileSync(
      new URL(`../src/shared/i18n/locales/${code}.json`, import.meta.url),
      "utf8",
    ),
  );

test("every locale contains every source message and preserves interpolation variables", () => {
  const source = catalog("en");
  const placeholders = (text) =>
    [...text.matchAll(/\{([A-Za-z_][A-Za-z_0-9]*)\}/g)]
      .map((match) => match[1])
      .sort();
  for (const locale of i18n.languages) {
    const values = catalog(locale.code);
    for (const key of Object.keys(source)) {
      assert.equal(
        typeof values[key],
        "string",
        `${locale.code}: missing ${key}`,
      );
      assert.ok(values[key].trim(), `${locale.code}: empty ${key}`);
      assert.deepEqual(
        placeholders(values[key]),
        placeholders(key),
        `${locale.code}: variables ${key}`,
      );
    }
  }
});

test("translated templates preserve user values and settings search ignores accents", () => {
  i18n.setLocaleData("hu", {
    "Hello {name}": "Szia {name}",
    Appearance: "Megjelenés",
  });
  assert.equal(
    i18n.t("Hello {name}", { name: "English user text <tag>" }),
    "Szia English user text <tag>",
  );
  assert.equal(i18n.t("Unknown phrase"), "Unknown phrase");
  assert.equal(i18n.matchesSettings("megjelenes", ["Appearance"]), true);
  assert.equal(i18n.matchesSettings("voice", ["Appearance"]), false);
  i18n.setLocaleData("en", {});
});

test("backend progress templates translate without changing model names, paths or unknown diagnostics", () => {
  const { serverText } = loadSource("shared/i18n/messages.ts");
  i18n.setLocaleData("hu", catalog("hu"));
  assert.equal(
    serverText("Loading publisher/My Model"),
    "Betöltés: publisher/My Model",
  );
  assert.equal(
    serverText("Downloading 2/3 · model-{count}.gguf"),
    "Letöltés: 2/3 · model-{count}.gguf",
  );
  assert.equal(
    serverText("Loading my.model… The first load can take a moment."),
    "my.model betöltése… Az első betöltés eltarthat egy ideig.",
  );
  assert.equal(
    serverText("Provider error: preserve this diagnostic"),
    "Provider error: preserve this diagnostic",
  );
  assert.equal(
    serverText("A user wrote: Loading model"),
    "A user wrote: Loading model",
  );
  assert.equal(serverText(undefined), "");
  i18n.setLocaleData("en", {});
});

test("model categories and instruction terminology keep their application meaning", () => {
  assert.equal(catalog("hu")["Prompt"], "Utasítás");
  assert.equal(catalog("hu")["API key"], "API-kulcs");
  assert.equal(catalog("hu")["Switched off"], "Kikapcsolva");
  assert.equal(catalog("es")["Save and run"], "Guardar y ejecutar");
  assert.equal(catalog("fr")["Save and run"], "Enregistrer et exécuter");
  for (const locale of i18n.languages) {
    const values = catalog(locale.code);
    assert.match(values["A workflow needs 1–20 steps."], /20/);
    assert.match(values["Your next LoRA"], /LoRA/);
    assert.match(values["API key"], /API/);
    assert.match(values["Type DELETE OLD COPIES"], /DELETE OLD COPIES/);
    assert.match(
      values[
        "Type DELETE OLD COPIES to permanently remove the verified originals."
      ],
      /DELETE OLD COPIES/,
    );
  }
});

test("bundled extension labels localize without rewriting edited or user-created extensions", () => {
  const { extensionName, extensionDescription, groupName } = loadSource(
    "features/extensions/types.ts",
  );
  i18n.setLocaleData("hu", catalog("hu"));
  const builtin = {
    id: "servus-guide",
    source: "Bundled with Servus",
    name: "Servus guide",
    group: "Getting started",
    description:
      "Choose models, understand settings and get things done in Servus.",
  };
  assert.equal(extensionName(builtin), "Servus-útmutató");
  assert.equal(groupName(builtin), "Első lépések");
  assert.equal(
    extensionName({ ...builtin, name: "My customized guide" }),
    "My customized guide",
  );
  assert.equal(
    extensionDescription({
      ...builtin,
      description: "Keep my English instructions",
    }),
    "Keep my English instructions",
  );
  assert.equal(
    extensionName({ ...builtin, id: "user-skill", source: "local" }),
    "Servus guide",
  );
  assert.equal(
    groupName({ ...builtin, id: "user-skill", source: "local" }),
    "Getting started",
  );
  i18n.setLocaleData("en", {});
});
