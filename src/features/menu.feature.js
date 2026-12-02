const { Menu } = require("electron");
const { appName } = require("../config");
const { DEFAULT_LANGUAGE, translator } = require("../i18n");
const { showWindow } = require("./window.feature");

/**
 * The application menu in `lang`: standard macOS roles plus "Settings…" (⌘,), which opens the
 * settings view from anywhere in the app. Every label is set explicitly, so the menu follows the
 * app's language and not the system's. Tab shortcuts (⌘1-⌘9, ⌃⇥, ⌃⇧⇥) are handled in the renderer,
 * see src/renderer/shortcuts.js.
 */
function createMenu(lang = DEFAULT_LANGUAGE) {
  const t = translator(lang);
  const app = { app: appName };
  const template = [
    {
      label: appName,
      submenu: [
        { role: "about", label: t("menu.about", app) },
        { type: "separator" },
        {
          id: "settings",
          label: t("menu.settings"),
          accelerator: "CommandOrControl+,",
          click: () => showWindow("settings"),
        },
        { type: "separator" },
        { role: "services", label: t("menu.services") },
        { type: "separator" },
        { role: "hide", label: t("menu.hide", app) },
        { role: "hideOthers", label: t("menu.hideOthers") },
        { role: "unhide", label: t("menu.unhide") },
        { type: "separator" },
        { role: "quit", label: t("menu.quit", app) },
      ],
    },
    {
      label: t("menu.edit"),
      submenu: [
        { role: "undo", label: t("menu.undo") },
        { role: "redo", label: t("menu.redo") },
        { type: "separator" },
        { role: "cut", label: t("menu.cut") },
        { role: "copy", label: t("menu.copy") },
        { role: "paste", label: t("menu.paste") },
        { role: "pasteAndMatchStyle", label: t("menu.pasteAndMatchStyle") },
        { role: "delete", label: t("menu.delete") },
        { role: "selectAll", label: t("menu.selectAll") },
      ],
    },
    {
      label: t("menu.window"),
      submenu: [
        { role: "minimize", label: t("menu.minimize") },
        { role: "zoom", label: t("menu.zoom") },
        { type: "separator" },
        { role: "front", label: t("menu.front") },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

module.exports = { createMenu };
