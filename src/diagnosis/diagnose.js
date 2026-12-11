const { buildModel } = require("./model");
const { parseErrorLog } = require("./parse-cups-log");
const { runChecks } = require("./checks");
const { DEFAULT_LANGUAGE, translate } = require("../i18n");
const { pickFinding, pickVerdict, verdictOf } = require("./verdict");

/** A Verdict about the whole system, not about one device (`deviceId: null`). */
function errorVerdict(text, detail = null) {
  return { ...verdictOf(null), severity: "error", text, detail, deviceId: null };
}

/**
 * The top-level Verdict with the `deviceId` of the Printer it is about (`null` when all is well);
 * with more than one Printer it also names that Printer.
 */
function overallVerdict(printers, lang) {
  const tagged = printers.flatMap((printer) => printer.findings.map((finding) => ({ finding, printer })));
  const found = pickFinding(tagged.map(({ finding }) => finding));
  if (!found) {
    return { ...verdictOf(null, undefined, lang), deviceId: null };
  }
  const { printer } = tagged.find(({ finding }) => finding === found);
  const text = printers.length === 1 ? found.title : `${printer.name}: ${found.title}`;
  return { ...verdictOf(found, text, lang), deviceId: printer.id };
}

/**
 * A Scanner is not diagnosed, but whether the Mac sees it on USB is known: that is its Verdict.
 * `null` when the connection cannot be told (a network scanner, or only the vendor seen on USB).
 */
function scannerVerdict(scanner, lang) {
  if (scanner.usbConnected === true) {
    return { ...verdictOf(null), text: translate(lang, "scanner.verdict.ready") };
  }
  if (scanner.usbConnected === false) {
    return {
      ...verdictOf(null),
      severity: "error",
      text: translate(lang, "scanner.verdict.usbMissing"),
      recommendation: translate(lang, "scanner.verdict.usbMissing.recommendation"),
    };
  }
  return null;
}

/** The Diagnosis of a Snapshot; every text is in `lang`, raw codes, commands and names stay as they are. */
function diagnose(snapshot, now, lang = DEFAULT_LANGUAGE) {
  const log = snapshot.errorLog === null ? null : parseErrorLog(snapshot.errorLog);
  const devices = buildModel(snapshot).devices.map((device) => {
    if (device.kind !== "printer") {
      return { ...device, verdict: scannerVerdict(device, lang) };
    }
    const findings = runChecks(device, log, now, lang);
    return { ...device, findings, verdict: pickVerdict(findings, lang) };
  });
  // Only printers decide the Verdict; scanners never do.
  const printers = devices.filter((device) => device.kind === "printer");
  let verdict;
  if (printers.length > 0) {
    verdict = overallVerdict(printers, lang);
  } else if (snapshot.devicesError && devices.length === 0) {
    // lpstat failing is not the same as no printers being set up.
    verdict = errorVerdict(translate(lang, "verdict.cannotList"), snapshot.devicesError);
  } else {
    verdict = errorVerdict(translate(lang, "verdict.noPrinters"));
  }
  return { checkedAt: now, verdict, devices };
}

module.exports = { diagnose };
