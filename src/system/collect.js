const { execFile } = require("node:child_process");
const { readFile } = require("node:fs/promises");
const path = require("node:path");
const { parseLpstatDevices } = require("../diagnosis/parse-lpstat");

const TIMEOUT_MS = 10_000;
const PRINTER_REQUEST = "get-printer-attributes.test";

/**
 * Runs a command without a shell; never rejects (timeout/ENOENT give `code: null`). The default
 * timeout suits the read-only system tools; a slower command passes its own.
 */
function run(cmd, args, { timeout = TIMEOUT_MS } = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error && typeof error.code !== "number") {
        resolve({ stdout: stdout || "", stderr: error.message, code: null });
        return;
      }
      resolve({ stdout, stderr, code: error ? error.code : 0 });
    });
  });
}

/** Reads a text file, `null` when it cannot be read. */
async function readText(file) {
  try {
    return await readFile(file, "utf8");
  } catch {
    return null;
  }
}

async function ipptool(runCommand, queue, request) {
  const result = await runCommand("ipptool", ["-tv", `ipp://localhost/printers/${queue}`, request]);
  if (result.code === null) {
    return { text: null, error: result.stderr || "ipptool failed" };
  }
  return { text: result.stdout.length > 0 ? result.stdout : null, error: null };
}

async function collectQueue(runCommand, queue, jobsRequestPath) {
  const [printer, jobs] = await Promise.all([
    ipptool(runCommand, queue, PRINTER_REQUEST),
    ipptool(runCommand, queue, jobsRequestPath),
  ]);
  return { printer: printer.text, jobs: jobs.text, error: printer.error || jobs.error };
}

/** Why lpstat could not list the queues, `null` when it answered (also "No destinations added"). */
function devicesErrorOf(lpstat) {
  const message = lpstat.stderr.trim();
  if (lpstat.code === null) {
    return message || "lpstat did not answer";
  }
  if (lpstat.code !== 0 && !`${lpstat.stdout}${lpstat.stderr}`.includes("No destinations added")) {
    return message || `lpstat exited with code ${lpstat.code}`;
  }
  return null;
}

/** Gathers the raw system state; every source is optional and failures are kept per source. */
async function collectSnapshot({ run: runCommand, readText: read, jobsRequestPath }) {
  const [lpstat, lpstatDefault, usb, errorLog] = await Promise.all([
    runCommand("lpstat", ["-v"]),
    runCommand("lpstat", ["-d"]),
    runCommand("ioreg", ["-p", "IOUSB", "-l", "-w0"]),
    read("/var/log/cups/error_log"),
  ]);
  const devices = lpstat.stdout + lpstat.stderr;
  const entries = await Promise.all(
    parseLpstatDevices(devices).map(async ({ queue }) => [
      queue,
      await collectQueue(runCommand, queue, jobsRequestPath),
    ]),
  );
  return {
    devices,
    devicesError: devicesErrorOf(lpstat),
    // A failing `lpstat -d` means "no default known", not an error.
    defaultDestination: lpstatDefault.code === 0 ? lpstatDefault.stdout : null,
    usb: usb.stdout,
    errorLog,
    queues: Object.fromEntries(entries),
  };
}

/**
 * Sources that answer from a fixture directory instead of the real system.
 * Files of the optional `overlayDir` win over `dir`; `@NOW@` in a file becomes the current epoch
 * seconds, so a scenario can describe a status the printer reported just now.
 */
function fixtureSources(dir, overlayDir = null) {
  const failed = { stdout: "", stderr: "fixture missing", code: null };
  const readFixture = async (name) => {
    const text =
      (overlayDir && (await readText(path.join(overlayDir, name)))) ?? (await readText(path.join(dir, name)));
    return text === null ? null : text.replaceAll("@NOW@", String(Math.floor(Date.now() / 1000)));
  };
  const fromFile = async (name) => {
    const text = await readFixture(name);
    return text === null ? failed : { stdout: text, stderr: "", code: 0 };
  };
  return {
    async run(cmd, args) {
      if (cmd === "lpstat" && args[0] === "-d") return fromFile("lpstat-d.txt");
      if (cmd === "lpstat") {
        // An optional `lpstat-v.error.txt` simulates lpstat failing with that message.
        const error = await readFixture("lpstat-v.error.txt");
        return error === null ? fromFile("lpstat-v.txt") : { stdout: "", stderr: error, code: 1 };
      }
      if (cmd === "ioreg") return fromFile("usb.txt");
      // What a scanner says about itself; without the file nothing is known about it.
      if (path.basename(cmd) === "scan-helper" && args[0] === "probe") return fromFile("scan-probe.txt");
      if (cmd === "ipptool") {
        const queue = args[1].split("/").pop();
        const kind = path.basename(args[2]) === PRINTER_REQUEST ? "printer" : "jobs";
        return fromFile(`${kind}-${queue}.txt`);
      }
      return failed;
    },
    readText: (file) => readFixture(path.basename(file) === "error_log" ? "error_log.txt" : file),
  };
}

module.exports = { collectSnapshot, fixtureSources, run, readText };
