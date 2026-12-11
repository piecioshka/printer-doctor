const { parseIppTool } = require("./parse-ipptool");
const { parseLpstatDevices } = require("./parse-lpstat");
const { parseUsbDevices } = require("./parse-ioreg");
const { pickTestQueue } = require("./test-queue");

// CUPS printer-type bits: the device scans, and the device is a multifunction one.
const CUPS_PRINTER_SCANNER = 0x2000000;
const CUPS_PRINTER_MFP = 0x4000000;
const GENERIC_WORDS = new Set(["series"]);
const NETWORK_SCHEMES = new Set(["dnssd", "ipp", "ipps", "lpd", "socket"]);
const STATES = new Set(["idle", "processing", "stopped"]);

function toList(value) {
  if (value === undefined) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
}

function toDate(value) {
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000) : null;
}

function toNumber(value) {
  const number = Number(value);
  return value !== undefined && Number.isFinite(number) ? number : null;
}

function connectionOf(uri) {
  const scheme = uri.split(":")[0];
  // ippusb is IPP over USB.
  if (scheme === "usb" || scheme === "ippusb") {
    return "usb";
  }
  return NETWORK_SCHEMES.has(scheme) ? "network" : "other";
}

function serialOf(uri) {
  const match = /[?&]serial=([^&]+)/.exec(uri);
  return match ? decodeURIComponent(match[1]) : null;
}

function buildJob(group) {
  const reasons = toList(group["job-state-reasons"]);
  return {
    id: Number(group["job-id"]),
    name: group["job-name"] ?? null,
    state: group["job-state"] ?? "unknown",
    reasons,
    pagesPrinted: toNumber(group["job-impressions-completed"]),
    createdAt: toDate(group["time-at-creation"]),
    completedAt: toDate(group["time-at-completed"]),
  };
}

function buildJobs(text) {
  if (text === null) {
    return [];
  }
  return parseIppTool(text)
    .filter((group) => group["job-id"] !== undefined)
    .map(buildJob)
    .sort((a, b) => b.id - a.id);
}

function buildSupplies(attrs) {
  const names = toList(attrs["marker-names"]);
  const types = toList(attrs["marker-types"]);
  const levels = toList(attrs["marker-levels"]);
  // CUPS keeps the levels from the last time the printer answered, usually the last job.
  const reportedAt = toDate(attrs["marker-change-time"]);
  return names.map((name, index) => {
    const level = toNumber(levels[index]);
    return { name, type: types[index] ?? "", level: level === null || level < 0 ? null : level, reportedAt };
  });
}

function buildQueue(name, uri, data) {
  const attrs = (data.printer !== null && parseIppTool(data.printer)[0]) || {};
  const accepting = attrs["printer-is-accepting-jobs"];
  return {
    name,
    uri,
    connection: connectionOf(uri),
    state: STATES.has(attrs["printer-state"]) ? attrs["printer-state"] : "unknown",
    acceptingJobs: accepting === undefined ? null : accepting === "true",
    reasons: toList(attrs["printer-state-reasons"]),
    // The reasons are as fresh as this time: CUPS only asks the printer while printing.
    reportedAt: toDate(attrs["printer-state-change-time"]),
    jobs: buildJobs(data.jobs),
    readError: data.error ?? null,
    attrs,
  };
}

function modelOf(queue) {
  return (queue.attrs["printer-make-and-model"] ?? queue.name).replace(/ CUPS$/, "");
}

/** A scanner that CUPS lists as a queue; a multifunction device that also prints is not one. */
function isScanner(attrs) {
  const type = Number(attrs["printer-type"]);
  return Number.isInteger(type) && (type & CUPS_PRINTER_SCANNER) !== 0 && (type & CUPS_PRINTER_MFP) === 0;
}

/** The queue name from `lpstat -d` output, `null` when there is no default destination. */
function defaultQueueOf(text) {
  const match = /^system default destination:\s*(\S+)/m.exec(text ?? "");
  return match ? match[1] : null;
}

/**
 * USB presence by model: true when a device matches vendor and product, null when only the vendor is
 * present (the product name may differ), false when no device of that vendor is attached.
 */
function seenOnUsb(usbDevices, model) {
  if (usbDeviceOf(usbDevices, model)) {
    return true;
  }
  const [vendor] = model.toLowerCase().split(/\s+/);
  return usbDevices.some((device) => device.vendor.toLowerCase() === vendor) ? null : false;
}

/** The USB device with the vendor and product of `model`, `null` when none is attached. */
function usbDeviceOf(usbDevices, model) {
  const [vendor, ...rest] = model.toLowerCase().split(/\s+/);
  const tokens = rest.filter((token) => !GENERIC_WORDS.has(token));
  return (
    usbDevices.find(
      (device) =>
        device.vendor.toLowerCase() === vendor && tokens.every((token) => device.product.toLowerCase().includes(token)),
    ) ?? null
  );
}

/** USB presence of a queue: by serial when it has one, else by model for ippusb, else unknown. */
function usbPresence(queue, model, usb) {
  const serial = serialOf(queue.uri);
  if (queue.connection !== "usb") {
    return null;
  }
  if (serial !== null) {
    return usb.serials.has(serial);
  }
  return queue.uri.startsWith("ippusb:") ? seenOnUsb(usb.devices, model) : null;
}

function buildScanner(queue, usb) {
  return {
    kind: "scanner",
    id: queue.name,
    name: modelOf(queue),
    // An ippusb URI carries no serial number, so it comes from the USB device of the same model.
    serial: queue.connection === "usb" ? (usbDeviceOf(usb.devices, modelOf(queue))?.serial ?? null) : null,
    isDefault: false,
    usbConnected: usbPresence(queue, modelOf(queue), usb),
    queues: [
      {
        name: queue.name,
        uri: queue.uri,
        connection: queue.connection,
        state: queue.state,
        acceptingJobs: queue.acceptingJobs,
        reportedAt: queue.reportedAt,
      },
    ],
  };
}

const byName = (a, b) => a.name.localeCompare(b.name);

/** Devices built from the snapshot: the default printer first, other printers by name, then scanners by name. */
function buildModel(snapshot) {
  const usbDevices = parseUsbDevices(snapshot.usb);
  const usb = { devices: usbDevices, serials: new Set(usbDevices.map((device) => device.serial).filter(Boolean)) };
  const defaultQueue = defaultQueueOf(snapshot.defaultDestination);
  const scanners = [];
  const entries = [];
  for (const { queue: name, uri } of parseLpstatDevices(snapshot.devices)) {
    const data = snapshot.queues[name] ?? { printer: null, jobs: null, error: null };
    const queue = buildQueue(name, uri, data);
    if (isScanner(queue.attrs)) {
      scanners.push(buildScanner(queue, usb));
      continue;
    }
    entries.push({ queue, serial: serialOf(uri), model: modelOf(queue) });
  }
  // Serial-bearing queues first, so model-only queues can join their Printer.
  entries.sort((a, b) => Number(b.serial !== null) - Number(a.serial !== null));
  const printers = new Map();
  for (const { queue, serial, model } of entries) {
    const known = serial ? printers.get(serial) : [...printers.values()].find((printer) => printer.name === model);
    const id = serial ?? known?.id ?? model;
    let printer = known;
    if (!printer) {
      printer = {
        kind: "printer",
        id,
        name: model,
        isDefault: false,
        serial,
        usbConnected: null,
        supplies: [],
        queues: [],
      };
      printers.set(id, printer);
    }
    if (queue.connection === "usb") {
      // Without a serial only an ippusb queue can be matched (by model); otherwise the connection is unknown.
      printer.usbConnected = printer.serial === null ? usbPresence(queue, model, usb) : usb.serials.has(printer.serial);
    }
    if (printer.supplies.length === 0) {
      printer.supplies = buildSupplies(queue.attrs);
    }
    if (queue.name === defaultQueue) {
      printer.isDefault = true;
    }
    const { attrs, ...publicQueue } = queue;
    printer.queues.push({ ...publicQueue, isDefault: queue.name === defaultQueue });
  }
  for (const printer of printers.values()) {
    const { queue, blocked } = pickTestQueue(printer);
    printer.testQueue = queue;
    printer.testBlocked = blocked;
  }
  const ordered = [...printers.values()].sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || byName(a, b));
  return { devices: [...ordered, ...scanners.sort(byName)] };
}

function buildPrinters(snapshot) {
  return buildModel(snapshot).devices.filter((device) => device.kind === "printer");
}

module.exports = { buildModel, buildPrinters };
