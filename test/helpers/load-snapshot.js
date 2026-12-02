const fs = require("node:fs");
const path = require("node:path");

const FIXTURES = path.join(__dirname, "..", "fixtures");

function readOrNull(file) {
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
}

// Reads a fixture scenario directory into the Snapshot shape used by buildPrinters.
function load(scenario) {
  const dir = path.join(FIXTURES, scenario);
  const queues = {};
  for (const line of fs.readFileSync(path.join(dir, "lpstat-v.txt"), "utf8").split(/\r?\n/)) {
    const match = /^device for ([^:]+):/.exec(line);
    if (match) {
      queues[match[1]] = {
        printer: readOrNull(path.join(dir, `printer-${match[1]}.txt`)),
        jobs: readOrNull(path.join(dir, `jobs-${match[1]}.txt`)),
        error: null,
      };
    }
  }
  return {
    devices: fs.readFileSync(path.join(dir, "lpstat-v.txt"), "utf8"),
    devicesError: null,
    defaultDestination: readOrNull(path.join(dir, "lpstat-d.txt")),
    usb: fs.readFileSync(path.join(dir, "usb.txt"), "utf8"),
    errorLog: readOrNull(path.join(dir, "error_log.txt")),
    queues,
  };
}

module.exports = { load };
