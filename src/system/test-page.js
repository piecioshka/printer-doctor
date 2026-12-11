const { parseIppTool } = require("../diagnosis/parse-ipptool");

const POLL_MS = 2000;
const TIMEOUT_MS = 60_000;
const REPORT_LEVELS_TIMEOUT_MS = 20_000;
const FINAL_STATES = new Set(["completed", "aborted", "canceled"]);
const COMMAND_FORMAT = "application/vnd.cups-command";

/** An error with a `code` the renderer words in the user's language. */
function codedError(code, message) {
  return Object.assign(new Error(message), { code });
}

/** `request id is <queue>-<id> (1 file(s))` -> the job number, `null` when lp said something else. */
function parseJobId(text) {
  const match = /request id is \S+-(\d+)\b/.exec(text);
  return match ? Number(match[1]) : null;
}

async function ipptool(run, queue, request, variables = []) {
  const args = [
    "-tv",
    ...variables.flatMap((variable) => ["-d", variable]),
    `ipp://localhost/printers/${queue}`,
    request,
  ];
  const result = await run("ipptool", args);
  return result.code === null ? "" : result.stdout;
}

async function jobState(run, queue, request, jobId) {
  const [attrs] = parseIppTool(await ipptool(run, queue, request, [`jobid=${jobId}`]));
  const state = attrs?.["job-state"];
  return typeof state === "string" ? state : null;
}

const toList = (value) => (Array.isArray(value) ? value : value === undefined ? [] : [value]);

async function printerAttrs(run, queue, request) {
  const [attrs] = parseIppTool(await ipptool(run, queue, request));
  return attrs ?? {};
}

async function printerReasons(run, queue, request) {
  return toList((await printerAttrs(run, queue, request))["printer-state-reasons"]);
}

/** Waits for a job to end; the job state, or `null` when `deadline` passed first. */
async function followJob({ run, queue, requests, sleep, now }, jobId, deadline) {
  while (now() < deadline) {
    await sleep(POLL_MS);
    const state = await jobState(run, queue, requests.job, jobId);
    if (FINAL_STATES.has(state)) {
      return state;
    }
  }
  return null;
}

/**
 * Asks the driver for the current supply levels and printer reasons. Some drivers (Brother over USB)
 * refresh them only on this CUPS command, not while printing. Uses no paper; failures are ignored.
 */
async function reportLevels(options, deadline) {
  const { run, queue, requests, reportLevelsPath } = options;
  if (!reportLevelsPath) {
    return;
  }
  const commands = toList((await printerAttrs(run, queue, requests.printer))["printer-commands"]);
  if (!commands.includes("ReportLevels")) {
    return;
  }
  const lp = await run("lp", ["-d", queue, "-o", `document-format=${COMMAND_FORMAT}`, reportLevelsPath]);
  const jobId = lp.code === 0 ? parseJobId(lp.stdout) : null;
  if (jobId !== null) {
    await followJob(options, jobId, deadline);
  }
}

/**
 * Prints the bundled one-page PDF and follows the job until it ends or 60 s pass. After a completed
 * job it also asks for the supply levels when the driver supports it (`reportLevelsPath`).
 * `run` and `sleep` are injected, so tests never touch a real printer or wait.
 */
async function printTestPage(options) {
  const { run, queue, pdfPath, requests, now = Date.now } = options;
  if (!queue) {
    throw codedError("noQueue", "No queue to print on");
  }
  const lp = await run("lp", ["-d", queue, pdfPath]);
  if (lp.code !== 0) {
    const detail = lp.stderr.trim();
    // What lp said stays as the system wrote it; without it the renderer words the failure.
    throw codedError(detail ? "lp" : "lpSilent", detail || "lp failed");
  }
  const jobId = parseJobId(lp.stdout);
  if (jobId === null) {
    throw codedError("noJobId", "lp did not report a job id");
  }
  const context = { ...options, now };
  const state = await followJob(context, jobId, now() + TIMEOUT_MS);
  if (state === "completed") {
    await reportLevels(context, now() + REPORT_LEVELS_TIMEOUT_MS);
  }
  return { jobId, state: state ?? "timed-out", reasons: await printerReasons(run, queue, requests.printer) };
}

module.exports = { printTestPage, parseJobId };
