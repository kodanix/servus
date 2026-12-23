const {
  app,
  BrowserWindow,
  protocol,
  net,
  session,
  shell,
  ipcMain,
  dialog,
  Menu,
  globalShortcut,
} = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { once } = require("node:events");
const { setTimeout: delay } = require("node:timers/promises");
const { Backend } = require("./backend.cjs");
const { Preferences } = require("./preferences.cjs");
const { Updates } = require("./updates.cjs");
const { QuickCapture } = require("./quick-capture.cjs");
const { Localization } = require("./localization.cjs");
const { recoverWindow } = require("./recovery.cjs");
const { prepareUpdate } = require("./prepare-update.cjs");
const { removeUpdateLeftovers } = require("./update-leftovers.cjs");
const localization = new Localization(
  app.isPackaged
    ? path.join(app.getAppPath(), "locales")
    : path.resolve(__dirname, "../../frontend/src/shared/i18n/locales"),
);
const t = (source) => localization.t(source);
const {
  dataRoot,
  externalLink,
  trustedFrame,
  clipboardWrite,
  microphoneRequest,
} = require("./paths.cjs");

app.setName("Servus");
if (process.platform === "linux") app.setDesktopName("servus.desktop");
app.setAppUserModelId("io.github.kodanix.servus");
app.enableSandbox();
protocol.registerSchemesAsPrivileged([
  {
    scheme: "servus",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);
const customRoot = process.argv
  .find((value) => value.startsWith("--data-dir="))
  ?.slice(11);
if (customRoot && !path.isAbsolute(customRoot))
  throw new Error("--data-dir must be an absolute path.");
const root =
  customRoot || dataRoot(process.platform, process.env, app.getPath("home"));
fs.mkdirSync(root, { recursive: true });
app.setPath("userData", path.join(root, "desktop"));
const ownInstance = app.requestSingleInstanceLock();
if (!ownInstance) app.quit();
/** The window frame is drawn by the app. Only the system's own buttons sit on top of it. */
const TITLE_BAR = 34;
const frameColors = {
  dark: { color: "#0a1220", symbolColor: "#c6cfde" },
  light: { color: "#dfe6f0", symbolColor: "#34475f" },
};
let window, splash, backend, updates, preferences, quickCapture;
let startupError = null,
  starting = false,
  ready = false,
  allowQuit = false,
  closing = false;
const origin = "servus://app";
const startupURL = "servus://startup/";
const state = () => ({
  version: app.getVersion(),
  platform: process.platform,
  dataDirectory: root,
  startupError: startupError ? t(startupError) : null,
  ready,
  splashVisible: !!splash?.isVisible(),
  language: localization.locale,
  startupLabels: localization.startup(),
  quickCapture: quickCapture?.status(),
  update: updates?.state || { phase: "idle", automatic: true, message: "" },
});
const publish = () => {
  for (const target of [window, splash])
    if (target && !target.isDestroyed())
      target.webContents.send("servus:status-changed", state());
};
function handle(name, callback) {
  ipcMain.handle("servus:" + name, async (event, value) => {
    if (!trustedFrame(event, origin, startupURL))
      throw new Error("This action is only available in the Servus window.");
    return callback(value);
  });
}
/** Load a hidden window and wait for its first picture. Shown earlier, it would be blank white. */
async function loadHidden(target, url) {
  const painted = once(target, "ready-to-show");
  await target.loadURL(url);
  await Promise.race([painted, delay(5000)]);
}
async function startBackend() {
  if (starting || ready) return state();
  starting = true;
  startupError = null;
  publish();
  try {
    await backend.start();
    ready = true;
    // The opening screen finishes its last movement while the app loads.
    publish();
    await Promise.all([loadHidden(window, origin + "/"), delay(650)]);
    window.show();
    window.focus();
    splash?.destroy();
    splash = null;
  } catch (error) {
    startupError = error.message;
  } finally {
    starting = false;
    publish();
  }
  return state();
}
async function quitSafely() {
  if (closing || allowQuit) return;
  closing = true;
  try {
    if (ready && !(await backend.idle())) {
      await dialog.showMessageBox(window, {
        type: "info",
        title: t("Work is still running"),
        message: t("Finish or stop your active tasks before closing Servus."),
        detail: t(
          "Your downloads and model tasks continue while this window is open.",
        ),
        buttons: [t("Keep Servus open")],
      });
      return;
    }
    if (
      updates?.state.phase === "ready" &&
      preferences.value.automaticUpdates
    ) {
      await updates.install({ restart: false });
      return;
    }
    if (ready) await backend.prepareUpdate();
    else await backend?.stop();
    allowQuit = true;
    app.quit();
  } catch (error) {
    startupError = error.message;
    publish();
  } finally {
    closing = false;
  }
}
if (ownInstance) {
  app.on("will-quit", () => quickCapture?.close());
  app.on("second-instance", () => {
    const target = splash || window;
    if (target) {
      if (target.isMinimized()) target.restore();
      target.show();
      target.focus();
    }
  });
  app.on("before-quit", (event) => {
    if (!allowQuit) {
      event.preventDefault();
      void quitSafely();
    }
  });
  app.on("window-all-closed", () => {
    if (!allowQuit) void quitSafely();
  });
  app
    .whenReady()
    .then(async () => {
      preferences = new Preferences(root);
      await preferences.load();
      localization.setLocale(preferences.value.language || app.getLocale());
      const runtime = app.isPackaged
        ? path.join(process.resourcesPath, "runtime")
        : path.resolve(__dirname, "../runtime");
      const iconPath = path.join(runtime, "icon.png");
      backend = new Backend({
        root,
        runtime,
        desktopExecutable: app.isPackaged ? process.execPath : undefined,
        onExit: () => {
          ready = false;
          if (!starting && !closing && !allowQuit) {
            startupError =
              "The local workspace stopped. Your saved work is kept. Retry to reopen it.";
            void window.loadURL(startupURL).then(publish);
          }
        },
      });
      protocol.handle("servus", async (request) => {
        const url = new URL(request.url);
        if (url.host === "startup") {
          const filename =
            url.pathname === "/" ? "startup.html" : url.pathname.slice(1);
          if (
            ![
              "startup.html",
              "startup.css",
              "startup.cjs",
              "icon.png",
            ].includes(filename)
          )
            return new Response("Not found", { status: 404 });
          const asset =
            filename === "icon.png" ? iconPath : path.join(__dirname, filename);
          return net.fetch(pathToFileURL(asset).href);
        }
        if (url.host !== "app" || !backend.origin)
          return new Response("Not ready", { status: 503 });
        const headers = new Headers(request.headers);
        headers.delete("host");
        headers.set("origin", backend.origin);
        headers.set("X-Servus-Desktop-Token", backend.token);
        const options = { method: request.method, headers, redirect: "error" };
        if (!["GET", "HEAD"].includes(request.method))
          options.body = await request.arrayBuffer();
        try {
          return await net.fetch(
            backend.origin + url.pathname + url.search,
            options,
          );
        } catch {
          return Response.json(
            {
              detail:
                "The local workspace disconnected. Reopen Servus to reconnect.",
            },
            { status: 503 },
          );
        }
      });
      let microphoneAllowed = false;
      session.defaultSession.setPermissionRequestHandler(
        async (contents, permission, callback, details) => {
          if (
            clipboardWrite(
              permission,
              contents,
              window?.webContents,
              details.requestingUrl,
            )
          ) {
            callback(true);
            return;
          }
          if (
            !microphoneRequest(
              permission,
              contents,
              window?.webContents,
              details.requestingUrl,
              details,
            )
          ) {
            callback(false);
            return;
          }
          try {
            if (!microphoneAllowed) {
              const choice = await dialog.showMessageBox(window, {
                type: "question",
                title: t("Allow microphone for dictation?"),
                message: t(
                  "Servus will listen only when you click the microphone or use the dictation shortcut.",
                ),
                detail: t(
                  "Speech is transcribed locally. Closing dictation stops the microphone. This permission lasts until Servus closes.",
                ),
                buttons: [t("Allow this session"), t("Don't allow")],
                defaultId: 1,
                cancelId: 1,
                noLink: true,
              });
              microphoneAllowed = choice.response === 0;
            }
            callback(microphoneAllowed && !contents.isDestroyed());
          } catch {
            callback(false);
          }
        },
      );
      session.defaultSession.setPermissionCheckHandler(
        (contents, permission, requestingOrigin, details) =>
          clipboardWrite(
            permission,
            contents,
            window?.webContents,
            requestingOrigin,
          ) ||
          (microphoneAllowed &&
            microphoneRequest(
              permission,
              contents,
              window?.webContents,
              requestingOrigin,
              details,
            )),
      );
      const shared = {
        show: false,
        backgroundColor: frameColors.dark.color,
        title: "Servus",
        icon: iconPath,
        webPreferences: {
          preload: path.join(__dirname, "preload.cjs"),
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
          webSecurity: true,
          webviewTag: false,
          spellcheck: false,
        },
      };
      window = new BrowserWindow({
        ...shared,
        width: 1320,
        height: 880,
        minWidth: 720,
        minHeight: 540,
        titleBarStyle: "hidden",
        titleBarOverlay: { ...frameColors.dark, height: TITLE_BAR },
      });
      // The menu only provides keyboard shortcuts. Everything in it is also in the app.
      window.setMenuBarVisibility(false);
      splash = new BrowserWindow({
        ...shared,
        width: 340,
        height: 400,
        frame: false,
        resizable: false,
        maximizable: false,
        fullscreenable: false,
      });
      splash.setMenuBarVisibility(false);
      window.webContents.setWindowOpenHandler(({ url }) => {
        const safe = externalLink(url);
        if (safe) void shell.openExternal(safe);
        return { action: "deny" };
      });
      window.webContents.on("will-navigate", (event, url) => {
        const target = new URL(url);
        if (
          target.protocol !== "servus:" ||
          !["app", "startup"].includes(target.host)
        ) {
          event.preventDefault();
          const safe = externalLink(url);
          if (safe) void shell.openExternal(safe);
        }
      });
      recoverWindow(window.webContents);
      for (const target of [window, splash])
        target.on("close", (event) => {
          if (!allowQuit) {
            event.preventDefault();
            void quitSafely();
          }
        });
      let updater;
      const keyFile = path.join(app.getAppPath(), "update-public-key.pem");
      const updateEnabled = app.isPackaged && fs.existsSync(keyFile);
      if (updateEnabled) {
        updater = require("electron-updater").autoUpdater;
        const { SignedGitHubProvider } = require("./update-provider.cjs");
        updater.setFeedURL({
          provider: "custom",
          updateProvider: SignedGitHubProvider,
          publicKey: fs.readFileSync(keyFile, "utf8"),
          platform: process.platform,
          arch: process.arch,
        });
        updater.logger = null;
      }
      updates = new Updates({
        updater,
        preferences,
        backend,
        enabled: updateEnabled,
        publish,
        installedVersion: app.getVersion(),
        prepare: prepareUpdate,
        onInstall: () => {
          allowQuit = true;
        },
      });
      handle("status", state);
      handle("language", async (value) => {
        await preferences.setLanguage(value);
        localization.setLocale(preferences.value.language);
        installMenu();
        publish();
        return state();
      });
      handle("frame", (theme) => {
        window.setTitleBarOverlay({
          ...(frameColors[theme] || frameColors.dark),
          height: TITLE_BAR,
        });
      });
      handle("check-updates", async () => {
        if (updates.state.phase === "available") await updates.download();
        else await updates.check();
        return state();
      });
      handle("install-update", async () => {
        await updates.install();
        return state();
      });
      handle("automatic-updates", async (enabled) => {
        await updates.automatic(enabled);
        return state();
      });
      quickCapture = new QuickCapture({
        shortcuts: globalShortcut,
        preferences,
        publish,
        wayland: process.platform === "linux" && !!process.env.WAYLAND_DISPLAY,
        openChat: (sequence) => {
          if (!window || window.isDestroyed()) return;
          if (window.isMinimized()) window.restore();
          window.show();
          window.focus();
          if (ready) window.webContents.send("servus:quick-capture", sequence);
        },
      });
      quickCapture.restore();
      handle("quick-capture", async (value) => {
        await quickCapture.configure(value);
        return state();
      });
      handle("choose-folder", async () => {
        const choice = await dialog.showOpenDialog(window, {
          title: t("Choose a folder"),
          properties: ["openDirectory"],
        });
        return choice.canceled ? null : choice.filePaths[0] || null;
      });
      handle("retry-startup", startBackend);
      handle("open-data", () => shell.openPath(root));
      handle("open-logs", () => shell.openPath(path.join(root, "logs")));
      function installMenu() {
        Menu.setApplicationMenu(
          Menu.buildFromTemplate([
            {
              label: "Servus",
              submenu: [
                {
                  label: t("Check for updates"),
                  click: () => {
                    window.webContents.send("servus:open-updates");
                    void updates.check();
                  },
                },
                {
                  label: t("Open data folder"),
                  click: () => void shell.openPath(root),
                },
                { type: "separator" },
                { role: "quit", label: t("Quit") },
              ],
            },
            {
              label: t("Edit"),
              submenu: [
                { role: "undo", label: t("Undo") },
                { role: "redo", label: t("Redo") },
                { type: "separator" },
                { role: "cut", label: t("Cut") },
                { role: "copy", label: t("Copy") },
                { role: "paste", label: t("Paste") },
                { role: "selectAll", label: t("Select all") },
              ],
            },
            {
              label: t("View"),
              submenu: [
                { role: "reload", label: t("Reload") },
                { role: "resetZoom", label: t("Actual size") },
                { role: "zoomIn", label: t("Zoom in") },
                { role: "zoomOut", label: t("Zoom out") },
                { role: "togglefullscreen", label: t("Toggle fullscreen") },
              ],
            },
          ]),
        );
      }
      installMenu();
      await loadHidden(splash, startupURL);
      splash.show();
      await startBackend();
      if (preferences.value.automaticUpdates) {
        // Look for a new version right away, so it can download while the person works.
        const timer = setTimeout(() => void updates.check(), 3000);
        timer.unref();
      }
      if (app.isPackaged) {
        // After the installer had its own chance to tidy up.
        const tidy = setTimeout(
          () => void removeUpdateLeftovers(path.dirname(process.execPath)),
          60_000,
        );
        tidy.unref();
      }
      const interval = setInterval(
        () => {
          if (preferences.value.automaticUpdates) void updates.check();
        },
        6 * 60 * 60 * 1000,
      );
      interval.unref();
    })
    .catch((error) => {
      dialog.showErrorBox(t("Servus could not open"), t(error.message));
      allowQuit = true;
      app.quit();
    });
}
