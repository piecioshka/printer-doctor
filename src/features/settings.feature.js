const { spawn } = require("node:child_process");
const { existsSync } = require("node:fs");
const { mkdir, mkdtemp, rename, rm } = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { app, dialog, ipcMain, shell } = require("electron");
const { appName, bundleId, dataDir, loginItemStub } = require("../config");
const { getWindow } = require("./window.feature");
const { getLanguage } = require("./language.feature");
const { translator } = require("../i18n");
const {
  appLocations,
  bundlePath,
  formatBuild,
  readBuildInfo,
  trashFolderName,
  trashLayout,
  uninstallTargets,
} = require("../helpers/app-info.helper");

const isolated = Boolean(dataDir);
const build = formatBuild(readBuildInfo(path.join(__dirname, "..")));

/** The stubbed "launch at login" value of a test run. */
const loginItem = { enabled: false };

/** A development run is Electron's own bundle: registering it would open Electron at login, not the app. */
function canLaunchAtLogin() {
  return app.isPackaged || loginItemStub;
}

function launchesAtLogin() {
  return loginItemStub ? loginItem.enabled : app.getLoginItemSettings().openAtLogin;
}

/** Adds the app to the system's login items or removes it; answers with what the system says now. */
function setLaunchAtLogin(enabled) {
  if (!canLaunchAtLogin()) {
    throw new Error("Only the packaged app can launch at login");
  }
  if (loginItemStub) {
    loginItem.enabled = enabled === true;
  } else {
    app.setLoginItemSettings({ openAtLogin: enabled === true });
  }
  return launchesAtLogin();
}

function appInfo() {
  return {
    name: appName,
    version: app.getVersion(),
    build,
    canUninstall: app.isPackaged && bundlePath(app.getPath("exe")) !== null,
    canLaunchAtLogin: canLaunchAtLogin(),
    launchAtLogin: canLaunchAtLogin() && launchesAtLogin(),
  };
}

function targetOptions(bundle) {
  return {
    home: os.homedir(),
    bundle,
    dataDir: app.getPath("userData"),
    isolated,
    appName,
    bundleId,
  };
}

/** Folders and files of the app that exist on this Mac, for the settings view. */
function locations() {
  // A development run uses Electron's own bundle, which is not the app's.
  const bundle = app.isPackaged ? bundlePath(app.getPath("exe")) : null;
  return appLocations({ ...targetOptions(bundle), exists: existsSync });
}

/** Shows one of the app's locations in Finder; any other path is refused. */
function revealLocation(target) {
  if (!locations().some((location) => location.path === target)) {
    throw new TypeError("unknown location");
  }
  shell.showItemInFolder(target);
  return true;
}

/**
 * Gathers the targets in one dated folder and moves that folder to the Trash,
 * so the Trash shows a single item. A target on another volume cannot be
 * renamed into the folder and goes to the Trash on its own.
 */
async function trashTogether(targets) {
  const staging = await mkdtemp(path.join(app.getPath("temp"), `${bundleId}-uninstall-`));
  const folder = path.join(staging, trashFolderName(appName, new Date()));
  for (const { source, destination } of trashLayout(targets, os.homedir(), folder)) {
    try {
      await mkdir(path.dirname(destination), { recursive: true });
      await rename(source, destination);
    } catch {
      await shell.trashItem(source);
    }
  }
  if (existsSync(folder)) {
    await shell.trashItem(folder);
  }
  await rm(staging, { recursive: true, force: true });
}

/**
 * Moves the app with its data, settings and caches to the Trash, then quits.
 * Chromium writes into the data folder once more while quitting, so a
 * detached shell removes what reappears there after the app exits.
 */
async function uninstall() {
  const bundle = bundlePath(app.getPath("exe"));
  if (!app.isPackaged || !bundle) {
    throw new Error("Only the packaged app can uninstall itself");
  }
  const t = translator(getLanguage());
  const { response } = await dialog.showMessageBox(getWindow(), {
    type: "warning",
    message: t("uninstall.message", { app: appName }),
    detail: t("uninstall.detail"),
    buttons: [t("uninstall.confirm"), t("common.cancel")],
    defaultId: 1,
    cancelId: 1,
  });
  if (response !== 0) {
    return false;
  }
  const options = targetOptions(bundle);
  await trashTogether(uninstallTargets(options).filter((target) => existsSync(target)));
  const cleanup = spawn(
    "/bin/sh",
    [
      "-c",
      'while kill -0 "$1" 2>/dev/null; do sleep 0.2; done; rm -rf "$2"',
      "sh",
      String(process.pid),
      options.dataDir,
    ],
    { detached: true, stdio: "ignore" },
  );
  cleanup.unref();
  app.quit();
  return true;
}

function registerSettings() {
  ipcMain.handle("app:info", () => appInfo());
  ipcMain.handle("app:locations", () => locations());
  ipcMain.handle("app:reveal-location", (_event, target) => revealLocation(target));
  ipcMain.handle("app:uninstall", () => uninstall());
  ipcMain.handle("app:set-launch-at-login", (_event, enabled) => setLaunchAtLogin(enabled));
}

module.exports = { registerSettings };
