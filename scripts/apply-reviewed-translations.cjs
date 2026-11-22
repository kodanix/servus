const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const directory = path.join(root, "frontend/src/shared/i18n/locales");
const glossaryPath = path.join(__dirname, "ui-terminology.json");
const glossary = JSON.parse(fs.readFileSync(glossaryPath, "utf8"));
let rows = JSON.parse(fs.readFileSync(path.resolve(process.argv[2]), "utf8"));
const singleLocale = process.argv
  .find((arg) => arg.startsWith("--locale="))
  ?.slice(9);
const sourcePath = path.join(directory, "en.json");
const source = JSON.parse(fs.readFileSync(sourcePath, "utf8"));
const variables = (text) =>
  [...text.matchAll(/\{([A-Za-z_][A-Za-z_0-9]*)\}/g)]
    .map((match) => match[1])
    .sort()
    .join(",");
if (singleLocale) {
  if (!glossary.languages.includes(singleLocale))
    throw new Error("Unsupported locale");
  const catalogs = glossary.languages.map((code) =>
    JSON.parse(fs.readFileSync(path.join(directory, code + ".json"), "utf8")),
  );
  rows = Object.fromEntries(
    Object.entries(rows).map(([key, value]) => {
      if (!(key in source)) throw new Error("Unknown source: " + key);
      return [
        key.trim(),
        glossary.languages.map((code, index) =>
          code === singleLocale ? value.trim() : catalogs[index][key].trim(),
        ),
      ];
    }),
  );
}
for (const [key, translations] of Object.entries(rows)) {
  if (
    !Array.isArray(translations) ||
    translations.length !== glossary.languages.length
  )
    throw new Error(`Wrong language count: ${key}`);
  for (const value of translations) {
    if (
      typeof value !== "string" ||
      !value.trim() ||
      variables(value) !== variables(key)
    )
      throw new Error(`Invalid translation: ${key}`);
  }
  source[key] = key;
}
const updated = {};
for (const [index, language] of glossary.languages.entries()) {
  const target = path.join(directory, `${language}.json`);
  const values = JSON.parse(fs.readFileSync(target, "utf8"));
  let changed = 0;
  for (const [key, translations] of Object.entries(rows)) {
    const value = translations[index];
    for (const variant of Object.keys(source).filter(
      (sourceKey) => sourceKey.trim() === key,
    )) {
      const translated =
        (variant.startsWith(" ") ? " " : "") +
        value +
        (variant.endsWith(" ") ? " " : "");
      if (values[variant] !== translated) changed++;
      values[variant] = translated;
    }
    if (glossary.overrides?.[language]?.[key] !== undefined)
      glossary.overrides[language][key] = value;
  }
  fs.writeFileSync(target, JSON.stringify(values, null, 2) + "\n");
  updated[language] = changed;
}
for (const [key, translations] of Object.entries(rows))
  glossary.terms[key] = translations;
fs.writeFileSync(sourcePath, JSON.stringify(source, null, 2) + "\n");
fs.writeFileSync(glossaryPath, JSON.stringify(glossary, null, 2) + "\n");
console.log(JSON.stringify({ reviewed: Object.keys(rows).length, updated }));
