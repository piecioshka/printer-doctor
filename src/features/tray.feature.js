const { Menu, Tray, nativeImage } = require("electron");
const { trayIconPath, appName } = require("../config");
const { DEFAULT_LANGUAGE, translator } = require("../i18n");
const { showWindow } = require("./window.feature");

let tray = null;

function trayMenu(lang) {
  const t = translator(lang);
  return Menu.buildFromTemplate([
    { label: t("tray.open", { app: appName }), click: () => showWindow() },
    { label: t("menu.settings"), click: () => showWindow("settings") },
    { type: "separator" },
    { role: "about", label: t("menu.about", { app: appName }) },
    { role: "quit", label: t("menu.quit", { app: appName }) },
  ]);
}

function createTray() {
  // A template image: macOS colors the black shape to fit a light or dark menu bar.
  const image = nativeImage.createFromPath(trayIconPath);
  image.setTemplateImage(true);
  tray = new Tray(image);
  tray.setToolTip(appName);
  tray.setContextMenu(trayMenu(DEFAULT_LANGUAGE));
  return tray;
}

/** Rebuilds the tray menu in `lang`; does nothing without a tray (tests run without one). */
function updateTrayMenu(lang) {
  tray?.setContextMenu(trayMenu(lang));
}

module.exports = { createTray, updateTrayMenu };
