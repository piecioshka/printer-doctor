const { buildModel } = require("./model");
const { parseErrorLog } = require("./parse-cups-log");
const { runChecks } = require("./checks");
const { runScannerChecks } = require("./scanner-checks");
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
 * A Scanner's Findings and its Verdict. With no Finding (its connection cannot be told and it was
 * not asked to describe itself) the Verdict is `null`: nothing is known.
 */
function diagnoseScanner(scanner, probe, lang) {
  const findings = runScannerChecks(scanner, probe, lang);
  const capabilities =
    probe?.status === "ok" ? { widthMm: probe.widthMm, heightMm: probe.heightMm, maxDpi: probe.maxDpi } : null;
  if (findings.length === 0) {
    return { ...scanner, capabilities, findings, verdict: null };
  }
  const verdict = pickVerdict(findings, lang);
  if (verdict.severity === "ok") {
    verdict.text = translate(lang, "scanner.verdict.ready");
  }
  return { ...scanner, capabilities, findings, verdict };
}

/**
 * The Diagnosis of a Snapshot; every text is in `lang`, raw codes, commands and names stay as they
 * are. `snapshot.scanProbes` maps a Scanner's id to what it said about itself, when it was asked.
 */
function diagnose(snapshot, now, lang = DEFAULT_LANGUAGE) {
  const log = snapshot.errorLog === null ? null : parseErrorLog(snapshot.errorLog);
  const devices = buildModel(snapshot).devices.map((device) => {
    if (device.kind !== "printer") {
      return diagnoseScanner(device, snapshot.scanProbes?.[device.id] ?? null, lang);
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
