const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { Localization } = require("../src/localization.cjs");
const resources = path.resolve(__dirname, "../resources");
const locales = path.resolve(
  __dirname,
  "../../frontend/src/shared/i18n/locales",
);
/** One line per language: its code and what the window says, separated by tabs. */
function words() {
  const localization = new Localization(locales);
  return fs
    .readdirSync(locales)
    .filter((name) => name.endsWith(".json"))
    .map((name) => {
      const language = path.basename(name, ".json");
      localization.setLocale(language);
      return [language, ...localization.updating()].join("\t");
    })
    .join("\n");
}

/** Compile update-window.cs with the compiler every Windows has. */
function buildUpdateWindow() {
  const file = path.join(resources, "update-window.exe");
  const list = path.join(resources, "update-window.txt");
  fs.writeFileSync(list, words());
  execFileSync(
    path.join(
      process.env.SystemRoot || "C:\\Windows",
      "Microsoft.NET/Framework64/v4.0.30319/csc.exe",
    ),
    [
      "/nologo",
      "/target:winexe",
      "/optimize+",
      "/platform:anycpu",
      `/out:${file}`,
      `/resource:${list},words`,
      `/resource:${path.join(resources, "icon.png")},mascot`,
      "/reference:System.Drawing.dll",
      "/reference:System.Windows.Forms.dll",
      path.join(__dirname, "update-window.cs"),
    ],
    { stdio: "inherit" },
  );
  return file;
}
module.exports = { words, buildUpdateWindow };
if (require.main === module) buildUpdateWindow();
