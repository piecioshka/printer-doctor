const path = require("node:path");
const { app } = require("electron");

const root = app.getAppPath();

module.exports = {
  appName: "Printer Doctor",
  bundleId: "pl.piecioshka.printer-doctor",
  /** Test hook: end-to-end runs must never open a window on the developer's screen. */
  headless: process.env.APP_HEADLESS === "1",
  /** Test hook: an isolated data folder (in `tmp/`) instead of the real `userData`. */
  dataDir: process.env.APP_DATA_DIR || null,
  /** Test hook: `stub` keeps "launch at login" in memory, so a test never registers a login item. */
  loginItemStub: process.env.APP_LOGIN_ITEM === "stub",
  /** Test hook: read printer state from a fixture directory instead of the system. */
  fixturesDir: process.env.PRINTER_DOCTOR_FIXTURES || null,
  appIconPath: path.join(root, "icons", "app-icon.png"),
  notifyIconPath: path.join(root, "icons", "notify-icon.png"),
  trayIconPath: path.join(root, "icons", "tray-icon.png"),
  preloadPath: path.join(root, "src", "preload.js"),
  /** The compiled `native/scan-helper.swift`: next to `app.asar` when packaged, in the repo otherwise. */
  scanHelperPath: app.isPackaged
    ? path.join(process.resourcesPath, "scan-helper")
    : path.join(root, "native", "build", "scan-helper"),
  rendererPath: path.join(root, "src", "renderer", "index.html"),
};
