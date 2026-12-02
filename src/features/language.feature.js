const { ipcMain } = require("electron");
const { DEFAULT_LANGUAGE, dictionary, normalizeLanguage } = require("../i18n");
const { createMenu } = require("./menu.feature");
const { updateTrayMenu } = require("./tray.feature");

/**
 * The language of the main process texts: the app menu, the tray menu and dialogs. The renderer owns
 * the choice (localStorage `printer-doctor:lang`) and sends it on start and on every switch, so the
 * main process starts in English and never looks at the system language.
 */
let current = DEFAULT_LANGUAGE;

function getLanguage() {
  return current;
}

function setLanguage(lang) {
  current = normalizeLanguage(lang);
  createMenu(current);
  updateTrayMenu(current);
  return current;
}

function registerLanguage() {
  ipcMain.handle("app:set-language", (_event, lang) => setLanguage(lang));
  ipcMain.handle("i18n:dictionary", (_event, lang) => dictionary(lang));
}

module.exports = { getLanguage, registerLanguage };
