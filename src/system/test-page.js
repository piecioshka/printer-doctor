const { parseIppTool } = require("../diagnosis/parse-ipptool");

const POLL_MS = 2000;
const TIMEOUT_MS = 60_000;
const FINAL_STATES = new Set(["completed", "aborted", "canceled"]);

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

async function printerReasons(run, queue, request) {
  const [attrs] = parseIppTool(await ipptool(run, queue, request));
  const reasons = attrs?.["printer-state-reasons"] ?? [];
  return Array.isArray(reasons) ? reasons : [reasons];
}

/**
 * Prints the bundled one-page PDF and follows the job until it ends or 60 s pass.
 * `run` and `sleep` are injected, so tests never touch a real printer or wait.
 */
async function printTestPage({ run, queue, pdfPath, requests, sleep, now = Date.now }) {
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
  const startedAt = now();
  let state = null;
  while (now() - startedAt < TIMEOUT_MS) {
    await sleep(POLL_MS);
    state = await jobState(run, queue, requests.job, jobId);
    if (FINAL_STATES.has(state)) {
      return { jobId, state, reasons: await printerReasons(run, queue, requests.printer) };
    }
  }
  return { jobId, state: "timed-out", reasons: await printerReasons(run, queue, requests.printer) };
}

module.exports = { printTestPage, parseJobId };
