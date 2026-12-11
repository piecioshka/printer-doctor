const { finding, ok } = require("./checks");
const { DEFAULT_LANGUAGE, translator } = require("../i18n");

function usbConnection(scanner, t) {
  // Unknown (a network scanner, or only the vendor seen on USB) is not a pass: no Finding at all.
  if (scanner.usbConnected === null) {
    return [];
  }
  if (scanner.usbConnected === false) {
    return [
      finding(
        "usb-connection",
        "visibility",
        "error",
        null,
        t("check.scanner.usb.missing.title"),
        t("check.scanner.usb.missing.detail"),
        t("check.scanner.usb.missing.recommendation"),
      ),
    ];
  }
  return [ok("usb-connection", "visibility", null, t("check.scanner.usb.ok"))];
}

/** Whether the system's scanning service lists the scanner at all. */
function listed(probe, t) {
  if (probe.status === "notFound") {
    return [
      finding(
        "scanner-listed",
        "visibility",
        "error",
        null,
        t("check.scanner.listed.missing.title"),
        t("check.scanner.listed.missing.detail"),
        t("check.scanner.listed.missing.recommendation"),
      ),
    ];
  }
  return [ok("scanner-listed", "visibility", null, t("check.scanner.listed.ok"))];
}

/** "216 × 297 mm, up to 4800 dpi"; whatever the scanner did not say is left out. */
function describeCapabilities(probe, t) {
  const parts = [];
  if (probe.widthMm && probe.heightMm) {
    parts.push(t("check.scanner.answers.area", { width: probe.widthMm, height: probe.heightMm }));
  }
  if (probe.maxDpi) {
    parts.push(t("check.scanner.answers.resolution", { dpi: probe.maxDpi }));
  }
  return parts.join(", ");
}

/** Whether the scanner opened a session and described its glass: what a scan needs first. */
function answers(probe, t) {
  if (probe.status === "notFound") {
    return [];
  }
  if (probe.status === "ok") {
    return [
      finding("scanner-answers", "device", "ok", null, t("check.scanner.answers.ok"), describeCapabilities(probe, t)),
    ];
  }
  const detail = probe.status === "timeout" ? t("check.scanner.answers.timeout.detail") : probe.message || probe.status;
  return [
    finding(
      "scanner-answers",
      "device",
      "error",
      null,
      t("check.scanner.answers.failed.title"),
      detail,
      t("check.scanner.answers.failed.recommendation"),
    ),
  ];
}

/**
 * The Findings of one Scanner. `probe` is what the scanner said when asked to describe itself
 * (`null` when it was not asked or nothing is known); a scanner off USB is never asked.
 */
function runScannerChecks(scanner, probe, lang = DEFAULT_LANGUAGE) {
  const t = translator(lang);
  const asked = probe && scanner.usbConnected !== false ? [...listed(probe, t), ...answers(probe, t)] : [];
  return [...usbConnection(scanner, t), ...asked];
}

module.exports = { runScannerChecks };
