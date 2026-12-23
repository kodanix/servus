class Updates {
  constructor({
    updater,
    preferences,
    backend,
    enabled,
    publish,
    installedVersion,
    onInstall,
    prepare = async () => {},
  }) {
    this.updater = updater;
    this.preferences = preferences;
    this.backend = backend;
    this.enabled = enabled;
    this.publish = publish;
    this.onInstall = onInstall;
    this.prepare = prepare;
    this.state = {
      phase: enabled ? "idle" : "development",
      version: installedVersion,
      automatic: preferences.value.automaticUpdates,
      progress: 0,
      message: enabled
        ? "Updates are checked automatically."
        : "Updates are available in installed desktop builds.",
    };
    this.checking = false;
    this.installing = false;
    if (!enabled) return;
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = false;
    updater.allowDowngrade = false;
    updater.allowPrerelease = false;
    updater.disableWebInstaller = true;
    updater.on("checking-for-update", () =>
      this.set({ phase: "checking", message: "Checking for updates…" }),
    );
    updater.on("update-not-available", () =>
      this.set({ phase: "current", message: "Servus is up to date." }),
    );
    updater.on("update-available", (info) => {
      this.set({
        phase: "available",
        availableVersion: info.version,
        message: `Servus ${info.version} is available.`,
      });
      if (this.preferences.value.automaticUpdates) void this.download();
    });
    updater.on("download-progress", (progress) =>
      this.set({
        phase: "downloading",
        progress: Math.max(0, Math.min(100, progress.percent)),
        message: "Downloading the update. You can keep working.",
      }),
    );
    updater.on("update-downloaded", async (info) => {
      this.set({
        phase: "downloading",
        progress: 100,
        message: "Preparing the update. You can keep working.",
      });
      try {
        await this.prepare(info.downloadedFile);
      } catch {
        // Not prepared is only slower: the installer then does this part itself.
      }
      this.set({
        phase: "ready",
        availableVersion: info.version,
        progress: 100,
        message:
          "Update ready. Restart when your work is finished, or it will apply when you close Servus.",
      });
    });
    updater.on("error", (error) => this.fail(error));
  }
  set(patch) {
    Object.assign(this.state, patch);
    this.publish();
    return { ...this.state };
  }
  fail(error) {
    this.set({
      phase: error.code === "SERVUS_NO_RELEASE" ? "unpublished" : "error",
      message: String(error.message || error).slice(0, 500),
    });
  }
  async check() {
    if (
      !this.enabled ||
      this.checking ||
      ["downloading", "ready", "installing"].includes(this.state.phase)
    )
      return this.state;
    this.checking = true;
    try {
      await this.updater.checkForUpdates();
    } catch (error) {
      this.fail(error);
    } finally {
      this.checking = false;
    }
    return this.state;
  }
  async download() {
    if (this.state.phase !== "available") return this.state;
    this.set({
      phase: "downloading",
      progress: 0,
      message: "Downloading update…",
    });
    try {
      await this.updater.downloadUpdate();
    } catch (error) {
      this.fail(error);
    }
    return this.state;
  }
  async automatic(enabled) {
    await this.preferences.setAutomatic(enabled);
    this.set({ automatic: enabled });
    if (enabled) {
      if (this.state.phase === "available") void this.download();
      else void this.check();
    }
    return this.state;
  }
  // Silent: no installer window. restart reopens Servus on the new version; closing the app
  // applies the update without reopening it, so the next start is already current.
  async install({ restart = true } = {}) {
    if (!this.enabled || this.installing || this.state.phase !== "ready")
      return false;
    this.installing = true;
    try {
      await this.backend.prepareUpdate();
      this.set({ phase: "installing", message: "Installing update…" });
      this.onInstall();
      this.updater.quitAndInstall(true, restart);
      return true;
    } catch (error) {
      this.set({ phase: "ready", message: error.message });
      return false;
    } finally {
      this.installing = false;
    }
  }
}
module.exports = { Updates };
