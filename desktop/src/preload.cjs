const { contextBridge, ipcRenderer } = require("electron");
const invoke = (name, value) => ipcRenderer.invoke("servus:" + name, value);
contextBridge.exposeInMainWorld(
  "servusDesktop",
  Object.freeze({
    titleBar: true,
    setFrame: (theme) => invoke("frame", theme),
    status: () => invoke("status"),
    setLanguage: (value) => invoke("language", value),
    checkUpdates: () => invoke("check-updates"),
    installUpdate: () => invoke("install-update"),
    automaticUpdates: (enabled) => invoke("automatic-updates", enabled),
    quickCapture: (value) => invoke("quick-capture", value),
    chooseFolder: () => invoke("choose-folder"),
    retryStartup: () => invoke("retry-startup"),
    openData: () => invoke("open-data"),
    openLogs: () => invoke("open-logs"),
    onOpenUpdates: (callback) => {
      const handler = () => callback();
      ipcRenderer.on("servus:open-updates", handler);
      return () => ipcRenderer.removeListener("servus:open-updates", handler);
    },
    onQuickCapture: (callback) => {
      const handler = (_event, sequence) => callback(sequence);
      ipcRenderer.on("servus:quick-capture", handler);
      return () => ipcRenderer.removeListener("servus:quick-capture", handler);
    },
    onStatus: (callback) => {
      const handler = (_event, value) => callback(value);
      ipcRenderer.on("servus:status-changed", handler);
      return () => ipcRenderer.removeListener("servus:status-changed", handler);
    },
  }),
);
