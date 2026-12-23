const {
  _electron: electron,
  expect,
} = require("../../frontend/node_modules/playwright/test");
const { mainWindow } = require("./main_window.cjs");
const path = require("node:path");
const fs = require("node:fs");
const root = path.resolve(process.argv[2] || "");
const artifacts = path.resolve(__dirname, "../../artifacts");
if (!root.startsWith(artifacts + path.sep))
  throw new Error("Use a disposable directory inside workspace artifacts.");
fs.mkdirSync(root, { recursive: true });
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
    await page.waitForURL("servus://app/", { timeout: 90000 });
    const welcome = page.getByRole("dialog", { name: "Hello! I’m Servus." });
    if (
      (await page.evaluate(async () => (await fetch("/api/onboarding")).json()))
        .needs_setup
    ) {
      await welcome
        .getByRole("button", { name: "Skip, I have my own model or key" })
        .click();
      await expect(welcome).toBeHidden();
    }
    // Intercept only native dispatch to make the smoke repeatable without sending
    // OS-wide keystrokes. Registration itself still uses the real Electron API.
    await app.evaluate(({ globalShortcut }) => {
      const original = globalShortcut.register.bind(globalShortcut);
      globalShortcut.register = (accelerator, callback) => {
        globalThis.quickCaptureSmoke = callback;
        return original(accelerator, callback);
      };
    });
    const input = page.locator("textarea[data-chat-composer]");
    await input.fill("A private draft kept during quick capture.");
    await page
      .getByRole("button", { name: "App settings", exact: true })
      .click();
    const settings = page.getByRole("dialog", {
      name: "Settings",
      exact: true,
    });
    await settings
      .getByRole("searchbox", { name: "Search settings" })
      .fill("Quick capture");
    await expect(
      settings.getByText("No matching settings. Try a different word.", {
        exact: true,
      }),
    ).toHaveCount(0);
    await settings
      .getByRole("checkbox", { name: "Open Chat with a global shortcut" })
      .click();
    await expect
      .poll(() =>
        page.evaluate(
          async () =>
            (await window.servusDesktop.status()).quickCapture.registered,
        ),
      )
      .toBe(true);
    await app.evaluate(() => globalThis.quickCaptureSmoke());
    await expect(settings).toBeHidden();
    await expect(input).toHaveValue(
      "A private draft kept during quick capture.",
    );
    await expect(input).toBeFocused();
    const state = await page.evaluate(async () => ({
      native: await window.servusDesktop.status(),
      microphones: document.querySelectorAll(".dictation-mic.listening").length,
      nodes: typeof window.require,
      folderPicker: typeof window.servusDesktop.chooseFolder,
    }));
    if (
      !state.native.quickCapture.registered ||
      state.microphones ||
      state.nodes !== "undefined" ||
      state.folderPicker !== "function"
    )
      throw new Error("Quick capture isolation failed.");
    await page.evaluate(async () => {
      const status = await window.servusDesktop.status();
      await window.servusDesktop.quickCapture({
        enabled: false,
        accelerator: status.quickCapture.accelerator,
      });
    });
    if (
      await app.evaluate(({ globalShortcut }) =>
        globalShortcut.isRegistered("CommandOrControl+Alt+Space"),
      )
    )
      throw new Error("Shortcut remained registered after disabling.");
    await page.evaluate(() => {
      const originalFetch = window.fetch.bind(window);
      window.fetch = async (request, options) => {
        const url = String(request);
        if (url === "/api/dictation/status")
          return Response.json({
            ready: true,
            runtime_available: true,
            max_seconds: 120,
            preferences: {
              warm_seconds: 60,
              hotwords: "",
              use_draft_context: true,
              corrections_enabled: false,
              corrections: [],
              voice_commands: false,
            },
            setup_job: null,
          });
        if (url === "/api/dictation/sessions")
          return Response.json({
            id: "synthetic",
            sample_rate: 16000,
            max_seconds: 120,
            max_chunk_bytes: 192000,
          });
        if (url.startsWith("/api/dictation/sessions/synthetic"))
          return Response.json({
            text: "Synthetic local speech.",
            language: "en",
            seconds: 1,
            final: url.includes("final=true"),
          });
        return originalFetch(request, options);
      };
      navigator.mediaDevices.getUserMedia = async () => {
        const context = new AudioContext();
        const oscillator = context.createOscillator();
        const destination = context.createMediaStreamDestination();
        oscillator.connect(destination);
        oscillator.start();
        await context.resume();
        for (const track of destination.stream.getTracks()) {
          const stop = track.stop.bind(track);
          track.stop = () => {
            stop();
            void context.close().catch(() => {});
          };
        }
        return destination.stream;
      };
    });
    // Wait for the passive speech-status resource to see the synthetic fixture.
    await page.waitForTimeout(2200);
    await page
      .getByRole("button", { name: "Dictate a message", exact: true })
      .click();
    await expect(input).toHaveValue(
      "A private draft kept during quick capture. Synthetic local speech.",
      { timeout: 10000 },
    );
    await page
      .getByRole("button", { name: "Cancel dictation", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Dictate a message", exact: true }),
    ).toBeVisible();
    await page.screenshot({ path: path.join(root, "quick-capture.png") });
    console.log(
      "Quick capture native registration, IPC, draft focus, microphone isolation and disable passed. Real AudioWorklet loaded through the desktop protocol with a synthetic tone.",
    );
  } finally {
    await app.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
