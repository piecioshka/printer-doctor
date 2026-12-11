const { copyFile } = require("node:fs/promises");
const { existsSync } = require("node:fs");
const path = require("node:path");
const { app, BrowserWindow, dialog, ipcMain } = require("electron");
const { fixturesDir } = require("../config");
const { diagnose } = require("../diagnosis/diagnose");
const { normalizeLanguage, translate } = require("../i18n");
const { getLanguage } = require("./language.feature");
const { collectSnapshot, fixtureSources, run, readText } = require("../system/collect");
const { printTestPage } = require("../system/test-page");
const { BUNDLED_FILES, PRINTER_REQUEST } = require("../system/bundled-files");

const REQUEST_FILE = "get-jobs-all.test";
const AFTER_TEST_PAGE = "after-test-page";

/** The last diagnosis and whether a fixture "test page" was printed since the app started. */
const state = { last: null, fixtureTestPagePrinted: false };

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

/** Runs the diagnosis with its texts in `lang` (from the renderer); anything but `pl` is English. */
async function runDiagnosis(_event, lang) {
  const sources = fixturesDir ? fixtureSourcesNow() : { run, readText };
  const jobsRequestPath = fixturesDir ? REQUEST_FILE : await resolveJobsRequestPath();
  const result = diagnose(await collectSnapshot({ ...sources, jobsRequestPath }), new Date(), normalizeLanguage(lang));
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

module.exports = { registerDiagnosis, lastDevices };
