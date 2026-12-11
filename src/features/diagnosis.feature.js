const { copyFile } = require("node:fs/promises");
const { existsSync } = require("node:fs");
const path = require("node:path");
const { app, BrowserWindow, dialog, ipcMain } = require("electron");
const { fixturesDir, scanHelperPath } = require("../config");
const { diagnose } = require("../diagnosis/diagnose");
const { buildModel } = require("../diagnosis/model");
const { normalizeLanguage, translate } = require("../i18n");
const { getLanguage } = require("./language.feature");
const { collectSnapshot, fixtureSources, run, readText } = require("../system/collect");
const { printTestPage } = require("../system/test-page");
const { scannerUuid } = require("../system/scan");
const { probeScanner } = require("../system/scan-probe");
const { BUNDLED_FILES, PRINTER_REQUEST } = require("../system/bundled-files");

const REQUEST_FILE = "get-jobs-all.test";
const AFTER_TEST_PAGE = "after-test-page";

/** A scanner that failed its probe is asked again this long after, also by the automatic checks. */
const FAILED_PROBE_TTL_MS = 30_000;

/**
 * The last diagnosis, whether a fixture "test page" was printed since the app started, what each
 * scanner last said about itself (`probes`: id -> `{ probe, at }`) and whether a scan is running.
 */
const state = { last: null, fixtureTestPagePrinted: false, probes: new Map(), scanning: false };

/** ipptool and lp cannot read from inside `app.asar`, so a packaged app copies the file out first. */
async function resolveBundledFile(parts) {
  const source = path.join(__dirname, "..", "..", ...parts);
  if (!source.includes(".asar")) {
    return source;
  }
  const target = path.join(app.getPath("temp"), `printer-doctor-${path.basename(source)}`);
  await copyFile(source, target);
  return target;
}

function resolveJobsRequestPath() {
  return resolveBundledFile(BUNDLED_FILES.jobsRequest);
}

function fixtureSourcesNow() {
  const overlay = path.join(fixturesDir, AFTER_TEST_PAGE);
  const useOverlay = state.fixtureTestPagePrinted && existsSync(overlay);
  return fixtureSources(fixturesDir, useOverlay ? overlay : null);
}

/** Whether a scanner has to be asked again: on request, the first time, and a while after a failure. */
function probeIsDue(scannerId, fresh) {
  const cached = state.probes.get(scannerId);
  if (!cached || fresh) {
    return true;
  }
  return cached.probe?.status !== "ok" && Date.now() - cached.at > FAILED_PROBE_TTL_MS;
}

/**
 * Asks every scanner on USB to describe itself and gives the answers by scanner id. Opening a
 * session takes a few seconds, so the automatic checks reuse the last answer; a scanner off USB
 * is not asked and forgets its answer, and nothing is asked while a scan holds the scanner.
 */
async function probeScanners(snapshot, runCommand, fresh) {
  const scanners = buildModel(snapshot).devices.filter((device) => device.kind === "scanner");
  for (const id of [...state.probes.keys()]) {
    if (!scanners.some((scanner) => scanner.id === id && scanner.usbConnected !== false)) {
      state.probes.delete(id);
    }
  }
  const canProbe = !state.scanning && (fixturesDir || existsSync(scanHelperPath));
  await Promise.all(
    scanners
      .filter((scanner) => canProbe && scanner.usbConnected !== false && probeIsDue(scanner.id, fresh))
      .map(async (scanner) => {
        const probe = await probeScanner({
          run: runCommand,
          helperPath: scanHelperPath,
          uuid: scannerUuid(scanner.queues[0]?.uri),
          name: scanner.name,
        });
        state.probes.set(scanner.id, { probe, at: Date.now() });
      }),
  );
  return Object.fromEntries([...state.probes].map(([id, { probe }]) => [id, probe]));
}

/** A scan holds the scanner: while one runs, the diagnosis does not open its own session. */
function setScanning(scanning) {
  state.scanning = scanning;
}

/**
 * Runs the diagnosis with its texts in `lang` (from the renderer); anything but `pl` is English.
 * `fresh` is set when the user asked for it: every scanner is then asked again.
 */
async function runDiagnosis(_event, lang, { fresh = false } = {}) {
  const sources = fixturesDir ? fixtureSourcesNow() : { run, readText };
  const jobsRequestPath = fixturesDir ? REQUEST_FILE : await resolveJobsRequestPath();
  const snapshot = await collectSnapshot({ ...sources, jobsRequestPath });
  snapshot.scanProbes = await probeScanners(snapshot, sources.run, fresh === true);
  const result = diagnose(snapshot, new Date(), normalizeLanguage(lang));
  // Dates become ISO strings; the renderer only gets plain JSON.
  state.last = JSON.parse(JSON.stringify(result));
  return state.last;
}

/** The devices of the last diagnosis, empty before the first one. */
function lastDevices() {
  return state.last?.devices ?? [];
}

/** The printer in the last diagnosis that owns this queue, `null` for scanners and unknown queues. */
function printerOfQueue(queue) {
  return (
    lastDevices().find((device) => device.kind === "printer" && device.queues.some((item) => item.name === queue)) ??
    null
  );
}

async function confirmTestPage(event, name) {
  const lang = getLanguage();
  const { response } = await dialog.showMessageBox(BrowserWindow.fromWebContents(event.sender), {
    type: "question",
    buttons: [translate(lang, "testPage.print"), translate(lang, "common.cancel")],
    defaultId: 1,
    cancelId: 1,
    message: translate(lang, "testPage.dialog.message", { name }),
    detail: translate(lang, "testPage.dialog.detail"),
  });
  return response === 0;
}

async function printOnSystem(queue) {
  const [pdfPath, job, reportLevelsPath] = await Promise.all([
    resolveBundledFile(BUNDLED_FILES.testPage),
    resolveBundledFile(BUNDLED_FILES.jobRequest),
    resolveBundledFile(BUNDLED_FILES.reportLevels),
  ]);
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  return printTestPage({
    run,
    queue,
    pdfPath,
    reportLevelsPath,
    requests: { job, printer: PRINTER_REQUEST },
    sleep,
  });
}

async function handlePrintTestPage(event, queue) {
  const printer = typeof queue === "string" ? printerOfQueue(queue) : null;
  if (!printer) {
    return { status: "error", message: translate(getLanguage(), "testPage.notPrinter") };
  }
  if (!(await confirmTestPage(event, printer.name))) {
    return { status: "canceled" };
  }
  if (fixturesDir) {
    // Fixture mode never touches a real printer: pretend the job completed.
    state.fixtureTestPagePrinted = true;
    return { status: "done", jobId: 0, state: "completed", reasons: [] };
  }
  try {
    return { status: "done", ...(await printOnSystem(queue)) };
  } catch (error) {
    return { status: "error", code: error.code ?? null, message: error.message };
  }
}

function registerDiagnosis() {
  ipcMain.handle("diagnosis:run", runDiagnosis);
  ipcMain.handle("diagnosis:print-test-page", handlePrintTestPage);
}

module.exports = { registerDiagnosis, lastDevices, setScanning };
