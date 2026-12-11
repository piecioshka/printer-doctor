// Runs in the renderer sandbox: only `electron`, `events`, `timers` and `url`
// can be required here. Node work belongs to the main process.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("app", {
  info: () => ipcRenderer.invoke("app:info"),
  locations: () => ipcRenderer.invoke("app:locations"),
  revealLocation: (target) => ipcRenderer.invoke("app:reveal-location", target),
  diagnose: (lang, options) => ipcRenderer.invoke("diagnosis:run", lang, options),
  printTestPage: (queue) => ipcRenderer.invoke("diagnosis:print-test-page", queue),
  scan: (deviceId, kind) => ipcRenderer.invoke("scan:run", deviceId, kind),
  revealScan: (target) => ipcRenderer.invoke("scan:reveal", target),
  setLaunchAtLogin: (enabled) => ipcRenderer.invoke("app:set-launch-at-login", enabled),
  uninstall: () => ipcRenderer.invoke("app:uninstall"),
  setLanguage: (lang) => ipcRenderer.invoke("app:set-language", lang),
  dictionary: (lang) => ipcRenderer.invoke("i18n:dictionary", lang),
});
