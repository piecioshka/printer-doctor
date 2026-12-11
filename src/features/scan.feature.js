const { existsSync } = require("node:fs");
const path = require("node:path");
const { app, BrowserWindow, dialog, ipcMain, shell } = require("electron");
const { fixturesDir, scanHelperPath } = require("../config");
const { translate } = require("../i18n");
const { getLanguage } = require("./language.feature");
const { lastDevices, setScanning } = require("./diagnosis.feature");
const { run } = require("../system/collect");
const { SCAN_PRESETS, scanPage, scannerUuid } = require("../system/scan");

/** Where the save dialog opens for each kind of scan. */
const FOLDERS = { document: "documents", photo: "pictures" };

/** Files scanned since the app started: the only paths "Show in Finder" accepts. */
const scanned = new Set();

const pad = (number) => String(number).padStart(2, "0");

/** `2026-12-11 14.05.31`: sorts by time and has no character a file name cannot hold. */
function fileStamp(date) {
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${day} ${pad(date.getHours())}.${pad(date.getMinutes())}.${pad(date.getSeconds())}`;
}

function scannerById(id) {
  return lastDevices().find((device) => device.kind === "scanner" && device.id === id) ?? null;
}

/** Asks where to save the scan; `null` when the user cancels. The extension always fits the format. */
async function askForPath(event, kind) {
  const lang = getLanguage();
  const { extension } = SCAN_PRESETS[kind];
  const name = `${translate(lang, "scan.fileName", { date: fileStamp(new Date()) })}.${extension}`;
  const { canceled, filePath } = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
    title: translate(lang, `scan.${kind}`),
    buttonLabel: translate(lang, "scan.dialog.button"),
    defaultPath: path.join(app.getPath(FOLDERS[kind]), name),
    filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
  });
  if (canceled || !filePath) {
    return null;
  }
  return path.extname(filePath).toLowerCase() === `.${extension}` ? filePath : `${filePath}.${extension}`;
}

async function scanOnSystem(scanner, kind, outPath) {
  if (!existsSync(scanHelperPath)) {
    return { status: "error", code: "noHelper", message: "The scan helper is missing" };
  }
  setScanning(true);
  try {
    const uuid = scannerUuid(scanner.queues[0]?.uri);
    const { path: saved } = await scanPage({
      run,
      helperPath: scanHelperPath,
      kind,
      outPath,
      uuid,
      name: scanner.name,
    });
    scanned.add(saved);
    return { status: "done", path: saved };
  } catch (error) {
    return { status: "error", code: error.code ?? null, message: error.message };
  } finally {
    setScanning(false);
  }
}

async function handleScan(event, deviceId, kind) {
  const scanner = typeof deviceId === "string" ? scannerById(deviceId) : null;
  if (!scanner || !Object.hasOwn(SCAN_PRESETS, kind)) {
    return { status: "error", code: "notScanner", message: "That device is not a scanner in the last diagnosis" };
  }
  const outPath = await askForPath(event, kind);
  if (outPath === null) {
    return { status: "canceled" };
  }
  if (fixturesDir) {
    // Fixture mode never touches a real scanner: pretend the page was saved.
    scanned.add(outPath);
    return { status: "done", path: outPath };
  }
  return scanOnSystem(scanner, kind, outPath);
}

/** Shows a file scanned in this session in Finder; any other path is refused. */
function revealScan(_event, target) {
  if (!scanned.has(target)) {
    throw new TypeError("unknown scan");
  }
  shell.showItemInFolder(target);
  return true;
}

function registerScan() {
  ipcMain.handle("scan:run", handleScan);
  ipcMain.handle("scan:reveal", revealScan);
}

module.exports = { registerScan };
