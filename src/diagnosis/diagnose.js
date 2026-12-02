const { buildModel } = require("./model");
const { parseErrorLog } = require("./parse-cups-log");
const { runChecks } = require("./checks");
const { DEFAULT_LANGUAGE, translate } = require("../i18n");
const { pickFinding, pickVerdict, verdictOf } = require("./verdict");

function errorVerdict(text, detail = null) {
  return { ...verdictOf(null), severity: "error", text, detail };
}

/** The top-level Verdict; with more than one Printer it names the one it is about. */
function overallVerdict(printers, lang) {
  const tagged = printers.flatMap((printer) => printer.findings.map((finding) => ({ finding, printer })));
  const found = pickFinding(tagged.map(({ finding }) => finding));
  if (!found || printers.length === 1) {
    return verdictOf(found, found?.title, lang);
  }
  const { printer } = tagged.find(({ finding }) => finding === found);
  return verdictOf(found, `${printer.name}: ${found.title}`, lang);
}

/** The Diagnosis of a Snapshot; every text is in `lang`, raw codes, commands and names stay as they are. */
function diagnose(snapshot, now, lang = DEFAULT_LANGUAGE) {
  const log = snapshot.errorLog === null ? null : parseErrorLog(snapshot.errorLog);
  const devices = buildModel(snapshot).devices.map((device) => {
    if (device.kind !== "printer") {
      return device;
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
