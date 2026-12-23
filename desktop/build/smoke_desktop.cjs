const {
  _electron: electron,
} = require("../../frontend/node_modules/playwright");
const { mainWindow } = require("./main_window.cjs");
const path = require("node:path");
const fs = require("node:fs");
const root = path.resolve(process.argv[2]);
if (!root.split(path.sep).includes("artifacts"))
  throw new Error("Use a disposable artifacts directory.");
fs.mkdirSync(root, { recursive: true });
const preferencesPath = path.join(root, "desktop-preferences.json");
const preferences = fs.existsSync(preferencesPath)
  ? JSON.parse(fs.readFileSync(preferencesPath, "utf8"))
  : {};
fs.writeFileSync(
  preferencesPath,
  JSON.stringify({ ...preferences, language: "en", automaticUpdates: false }),
);
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([key]) =>
      !key.startsWith("PYTHON") &&
      !key.startsWith("UV_") &&
      key !== "ELECTRON_RUN_AS_NODE",
  ),
);
(async () => {
  const packaged = process.argv[3];
  const app = await electron.launch({
    chromiumSandbox: true,
    executablePath: packaged ? path.resolve(packaged) : require("electron"),
    args: [
      ...(packaged ? [] : [path.resolve(__dirname, "..")]),
      "--data-dir=" + root,
    ],
    env,
    timeout: 60000,
  });
  try {
    const page = await mainWindow(app);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.waitForURL("servus://app/", { timeout: 90000 });
    await page.goto("servus://startup/");
    const logo = page.getByRole("img", { name: "Servus", exact: true });
    await logo.waitFor();
    const logoLoaded = await logo.evaluate(async (image) => {
      await image.decode();
      return image.naturalWidth > 0 && image.naturalHeight > 0;
    });
    if (!logoLoaded) throw new Error("The startup mascot did not load.");
    const blocked = await app.evaluate(
      async ({ net }) =>
        (await net.fetch("servus://startup/backend.cjs")).status,
    );
    if (blocked !== 404)
      throw new Error("Startup must expose only its allowed assets.");
    await page.screenshot({ path: path.join(root, "startup.png") });
    console.log(
      "Startup mascot loaded; unrelated startup resources remain blocked.",
    );
    await page.goto("servus://app/");
    const setup = await page.evaluate(async () =>
      (await fetch("/api/onboarding")).json(),
    );
    if (setup.needs_setup) {
      await page.getByRole("dialog", { name: "Hello! I’m Servus." }).waitFor();
      await page.screenshot({ path: path.join(root, "welcome.png") });
      console.log(
        "Welcome visible; download button:",
        await page
          .getByRole("button", { name: "Download and start" })
          .isVisible(),
      );
      await page
        .getByRole("button", { name: "Skip, I have my own model or key" })
        .click();
      await page.getByRole("dialog").waitFor({ state: "hidden" });
    } else console.log("Existing profile reopened without repeating setup.");
    const status = await page.evaluate(() => window.servusDesktop.status());
    console.log(
      "Desktop status:",
      JSON.stringify({ ready: status.ready, version: status.version }),
    );
    const unsafe = await page.evaluate(() => ({
      node: typeof window.require,
      process: typeof window.process,
    }));
    if (unsafe.node !== "undefined" || unsafe.process !== "undefined")
      throw new Error("Renderer must not expose Node.");
    await page.locator(".app-shell").waitFor();
    await app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu().items[0].submenu.items[0].click(),
    );
    await page.getByRole("region", { name: "Application updates" }).waitFor();
    await page.getByRole("button", { name: "Check for updates" }).waitFor();
    await page.screenshot({ path: path.join(root, "updates.png") });
    console.log(
      "Update controls visible; renderer isolated; UI errors:",
      JSON.stringify(errors),
    );
    if (errors.length) throw new Error("Unexpected UI errors");
  } finally {
    await app.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
