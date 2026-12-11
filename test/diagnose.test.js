// Titles carry local times; pin the zone the fixtures were recorded in.
process.env.TZ = "Europe/Warsaw";

const { diagnose } = require("../src/diagnosis/diagnose");
const { runChecks } = require("../src/diagnosis/checks");
const { pickVerdict } = require("../src/diagnosis/verdict");
const { buildPrinters } = require("../src/diagnosis/model");
const { parseErrorLog } = require("../src/diagnosis/parse-cups-log");
const { load } = require("./helpers/load-snapshot");

const NOW = new Date("2026-11-24T00:00:00+01:00");
const LATER = new Date("2026-12-05T00:00:00+01:00");
// 30 minutes after the fixtures' printer-state-change-time (2026-11-23 22:10:11 +01:00).
const FRESH = new Date("2026-11-23T22:40:00+01:00");
const STATE_CHANGED = new Date(1795468211 * 1000);
const QUEUE = "Brother_HL_1210W_series";
const brother = (scenario, now = NOW) =>
  diagnose(load(scenario), now).devices.find((p) => p.name.startsWith("Brother"));
const find = (printer, check) => printer.findings.filter((f) => f.check === check);
const printerOf = (scenario) => buildPrinters(load(scenario)).find((p) => p.name.startsWith("Brother"));
const job = (id, state, minutesAgo = 0) => ({
  id,
  name: null,
  state,
  createdAt: new Date(NOW.getTime() - minutesAgo * 60000),
});

describe("diagnose verdicts", () => {
  it("says the toner is empty and what to do about it", () => {
    const result = diagnose(load("toner-empty"), NOW);
    expect(result.verdict).toMatchObject({
      severity: "error",
      text: "Toner is empty",
      recommendation: "Replace the toner cartridge.",
      command: null,
      reportedAt: STATE_CHANGED,
    });
    expect(result.verdict.steps).toHaveLength(7);
    expect(result.checkedAt).toBeInstanceOf(Date);
  });

  it("lists the scanner as a device after the printer, with its own findings", () => {
    const result = diagnose(load("toner-empty"), NOW);
    expect(result.devices.map((d) => d.kind)).toEqual(["printer", "scanner"]);
    expect(result.devices[1].findings.map((f) => [f.check, f.severity])).toEqual([["usb-connection", "error"]]);
    expect(result).not.toHaveProperty("printers");
    expect(result).not.toHaveProperty("skipped");
  });

  it("gives a scanner a verdict from its USB connection only", () => {
    const [, unplugged] = diagnose(load("toner-empty"), NOW).devices;
    expect(unplugged.verdict).toMatchObject({
      severity: "error",
      text: "The scanner is not connected over USB",
      recommendation: "Check the cable and that the scanner is switched on",
    });
    const [, connected] = diagnose(load("ready"), NOW).devices;
    expect(connected.verdict).toMatchObject({ severity: "ok", text: "Ready to scan" });
    expect(diagnose(load("ready"), NOW, "pl").devices[1].verdict.text).toBe("Gotowy do skanowania");
    const snapshot = load("toner-empty");
    snapshot.usb +=
      '\n+-o Scanner@1  <class IOUSBHostDevice>\n  {\n    "USB Vendor Name" = "Canon"\n    "USB Product Name" = "Other"\n  }\n';
    expect(diagnose(snapshot, NOW).devices[1].verdict).toBeNull();
  });

  it("says which printer the verdict is about, and none for a verdict about the system", () => {
    expect(diagnose(load("toner-empty"), NOW).verdict.deviceId).toBe("X00000A0B000000");
    expect(diagnose(load("no-printers"), NOW).verdict.deviceId).toBeNull();
  });

  it("never lets a scanner decide the verdict", () => {
    const snapshot = load("healthy");
    snapshot.queues.Canon_LiDE_400.printer = snapshot.queues.Canon_LiDE_400.printer.replace(
      /printer-state-reasons \(keyword\) = none/,
      "printer-state-reasons (keyword) = toner-empty-error",
    );
    const result = diagnose(snapshot, NOW);
    expect(result.devices.map((d) => d.kind)).toEqual(["printer", "scanner"]);
    expect(result.verdict.severity).not.toBe("error");
  });

  it("keeps 'No printers are set up' when only a scanner exists", () => {
    const snapshot = load("toner-empty");
    snapshot.devices = snapshot.devices
      .split("\n")
      .filter((line) => !line.includes("Brother"))
      .join("\n");
    const result = diagnose(snapshot, NOW);
    expect(result.devices.map((d) => d.kind)).toEqual(["scanner"]);
    expect(result.verdict).toMatchObject({ severity: "error", text: "No printers are set up" });
  });

  it("names the printer when there is more than one", () => {
    const snapshot = load("toner-empty");
    snapshot.devices += "\ndevice for Acme: usb://Acme/Laser?serial=A00000000000001";
    snapshot.queues.Acme = {
      printer: snapshot.queues[QUEUE].printer.replace("Brother HL-1210W series CUPS", "Acme Laser CUPS"),
      jobs: null,
      error: null,
    };
    const result = diagnose(snapshot, NOW);
    expect(result.devices.filter((d) => d.kind === "printer")).toHaveLength(2);
    expect(result.verdict.text).toBe("Acme Laser: The printer is not connected over USB");
  });

  it("prefers the connection problem over other errors", () => {
    expect(diagnose(load("unplugged"), NOW).verdict).toMatchObject({
      severity: "error",
      text: "The printer is not connected over USB",
      recommendation: "Check the cable and that the printer is switched on",
    });
  });

  it("recommends enabling a stopped queue", () => {
    const [finding] = find(brother("queue-stopped"), "queue-state");
    expect(finding.severity).toBe("error");
    expect(finding.command).toBe(`cupsenable ${QUEUE}`);
    expect(finding.reportedAt).toEqual(STATE_CHANGED);
  });

  it("offers to release the held job, and names how to cancel only that job", () => {
    const [finding] = find(brother("held-job"), "held-jobs");
    expect(finding.severity).toBe("error");
    expect(finding.command).toBe(`lp -i ${QUEUE}-99999 -H resume`);
    expect(finding.recommendation).toContain(`cancel ${QUEUE}-99999`);
    expect(finding.recommendation).not.toContain("-a");
  });

  it("is ready to print when healthy and the status is fresh", () => {
    const snapshot = load("healthy");
    snapshot.errorLog = null;
    expect(diagnose(snapshot, FRESH).verdict).toMatchObject({ severity: "ok", text: "Ready to print" });
  });

  it("does not call a printer ready when its status is old", () => {
    expect(diagnose(load("healthy"), LATER).verdict).toMatchObject({
      severity: "warning",
      text: "The printer status is from 2026-11-23 22:10",
      recommendation: "The system only asks the printer while printing. Print a test page to get the current status.",
      reportedAt: STATE_CHANGED,
    });
  });

  it("reports missing printers", () => {
    const result = diagnose(load("no-printers"), NOW);
    expect(result.devices).toEqual([]);
    expect(result.verdict).toMatchObject({ severity: "error", text: "No printers are set up" });
  });

  it("does not call a failing lpstat 'no printers'", () => {
    const snapshot = load("no-printers");
    snapshot.devices = "";
    snapshot.devicesError = "lpstat: Bad file descriptor";
    expect(diagnose(snapshot, NOW).verdict).toMatchObject({
      severity: "error",
      text: "Could not list printers (the printing system did not respond)",
      detail: "lpstat: Bad file descriptor",
    });
  });
});

describe("stale-status", () => {
  it("warns once when the printer last reported more than an hour ago", () => {
    const findings = find(brother("toner-empty"), "stale-status");
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      category: "warnings",
      severity: "warning",
      title: "The printer status is from 2026-11-23 22:10",
      reportedAt: STATE_CHANGED,
    });
  });

  it("stays quiet within the hour", () => {
    expect(find(brother("toner-empty", FRESH), "stale-status")).toEqual([]);
  });

  it("stays quiet when the printer never reported a time", () => {
    const printer = printerOf("toner-empty");
    printer.queues[0] = { ...printer.queues[0], reportedAt: null };
    expect(runChecks(printer, [], NOW).filter((f) => f.check === "stale-status")).toEqual([]);
  });
});

describe("printer-reported times", () => {
  it("dates the printer reasons and the supply level", () => {
    const printer = printerOf("healthy");
    printer.queues[0] = { ...printer.queues[0], reasons: ["media-jam-error"] };
    printer.supplies = [{ name: "Black", type: "toner", level: 0, reportedAt: new Date(1795468123 * 1000) }];
    const findings = runChecks(printer, [], NOW);
    expect(findings.find((f) => f.title === "Paper jam").reportedAt).toEqual(STATE_CHANGED);
    expect(findings.find((f) => f.title === "Black is empty").reportedAt).toEqual(new Date(1795468123 * 1000));
  });
});

describe("recent-errors", () => {
  it("warns about recent log errors for the queue's jobs, with the log time", () => {
    const [finding] = find(brother("healthy"), "recent-errors");
    expect(finding.severity).toBe("warning");
    expect(finding.category).toBe("jobs");
    expect(finding.detail).toContain("Job held");
    expect(finding.loggedAt).toEqual(new Date("2026-11-23T22:10:11+01:00"));
  });

  it("ignores log entries older than 7 days", () => {
    expect(find(brother("healthy", LATER), "recent-errors")[0].severity).toBe("ok");
  });

  it("emits no finding when the log is unavailable", () => {
    const snapshot = load("healthy");
    snapshot.errorLog = null;
    const printer = diagnose(snapshot, NOW).devices.find((p) => p.name.startsWith("Brother"));
    expect(find(printer, "recent-errors")).toEqual([]);
  });
});

describe("runChecks", () => {
  it("emits no USB finding when the connection is unknown", () => {
    const printer = printerOf("toner-empty");
    printer.usbConnected = null;
    expect(runChecks(printer, [], NOW).filter((f) => f.check === "usb-connection")).toEqual([]);
  });

  it("de-duplicates reasons across queues", () => {
    const printer = printerOf("toner-empty");
    printer.queues.push({ ...printer.queues[0], name: "Other" });
    const titles = runChecks(printer, [], NOW).filter((f) => f.check === "printer-reasons");
    expect(titles.filter((f) => f.title === "Toner is empty")).toHaveLength(1);
  });

  it("carries the raw printer code on printer-reasons findings only", () => {
    const findings = runChecks(printerOf("toner-empty"), [], NOW);
    const reasons = findings.filter((f) => f.check === "printer-reasons" && f.severity !== "ok");
    expect(reasons.length).toBeGreaterThan(0);
    for (const item of reasons) {
      expect(typeof item.code).toBe("string");
      expect(item.detail).toContain(item.code);
    }
    for (const item of findings.filter((f) => f.check !== "printer-reasons" || f.severity === "ok")) {
      expect(item.code).toBeNull();
    }
  });

  it("reports a network queue that is offline only once", () => {
    const printer = printerOf("toner-empty");
    printer.queues[0] = { ...printer.queues[0], connection: "network", reasons: ["offline-report"] };
    const findings = runChecks(printer, [], NOW);
    const [finding] = findings.filter((f) => f.check === "network-reachable");
    expect(finding.title).toBe("The printer is offline on the network");
    expect(findings.find((f) => f.title === "Printer is offline")).toBeUndefined();
    expect(findings.find((f) => f.title === "The printer reports no problems")).toBeUndefined();
  });

  it("does not claim a network printer is reachable, only that it is not reported offline", () => {
    const printer = printerOf("healthy");
    printer.queues[0] = { ...printer.queues[0], connection: "network" };
    const [finding] = runChecks(printer, [], NOW).filter((f) => f.check === "network-reachable");
    expect(finding).toMatchObject({ severity: "ok", title: "No offline report from the printer" });
  });

  it("reports a queue that rejects jobs and one that cannot be read", () => {
    const printer = printerOf("healthy");
    printer.queues[0] = { ...printer.queues[0], acceptingJobs: false };
    const rejects = runChecks(printer, [], NOW).find((f) => f.command === `cupsaccept ${QUEUE}`);
    expect(rejects.title).toBe("The queue rejects new jobs");
    printer.queues[0] = { ...printer.queues[0], acceptingJobs: true, readError: "boom" };
    const unread = runChecks(printer, [], NOW).find((f) => f.title === "Could not read the queue");
    expect(unread.detail).toContain("boom");
  });

  it("warns when the queue state is unknown", () => {
    const printer = printerOf("healthy");
    printer.queues[0] = { ...printer.queues[0], state: "unknown" };
    const findings = runChecks(printer, [], NOW).filter((f) => f.check === "queue-state");
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ severity: "warning", title: "Could not read the queue state" });
  });

  it("warns about low supplies and stuck jobs, cancelling only the stuck job", () => {
    const printer = printerOf("healthy");
    printer.supplies = [{ name: "Black", type: "toner", level: 5, reportedAt: null }];
    printer.queues[0] = { ...printer.queues[0], jobs: [job(1, "pending", 20)] };
    const findings = runChecks(printer, [], NOW);
    expect(findings.find((f) => f.check === "supply-level").title).toBe("Black is low");
    const stuck = findings.find((f) => f.check === "held-jobs");
    expect(stuck.title).toBe("1 job is stuck");
    expect(stuck.command).toBe(`cancel ${QUEUE}-1`);
    expect(stuck.recommendation).toContain("only");
  });

  it("lists one command per held job, at most 5, newest first", () => {
    const printer = printerOf("healthy");
    const jobs = [7, 6, 5, 4, 3, 2].map((id) => job(id, "pending-held"));
    printer.queues[0] = { ...printer.queues[0], jobs };
    const held = runChecks(printer, [], NOW).find((f) => f.check === "held-jobs");
    expect(held.title).toBe("6 jobs are held");
    expect(held.command.split("\n")).toEqual([7, 6, 5, 4, 3].map((id) => `lp -i ${QUEUE}-${id} -H resume`));
  });

  it("checks every job, not only the newest 20", () => {
    const printer = printerOf("healthy");
    const jobs = [...Array.from({ length: 30 }, (_, i) => job(100 - i, "completed")), job(1, "pending-held")];
    printer.queues[0] = { ...printer.queues[0], jobs };
    const held = runChecks(printer, [], NOW).find((f) => f.check === "held-jobs");
    expect(held.command).toBe(`lp -i ${QUEUE}-1 -H resume`);
  });
});

describe("less duplicate noise", () => {
  it("shows the empty toner once, without the low toner or the empty supply level", () => {
    const findings = brother("toner-empty").findings;
    const titles = findings.filter((f) => f.severity !== "ok").map((f) => f.title);
    expect(titles).toContain("Toner is empty");
    expect(titles).not.toContain("Toner is low");
    expect(titles).not.toContain("A supply is empty");
    expect(titles).not.toContain("Black is empty");
    expect(find(brother("toner-empty"), "supply-level")).toEqual([]);
  });

  it("ignores old toner reasons once the level shows a new cartridge", () => {
    const printer = printerOf("toner-empty");
    printer.supplies = printer.supplies.map((supply) => ({ ...supply, level: 100 }));
    const findings = runChecks(printer, [], FRESH);
    expect(findings.filter((f) => f.severity !== "ok")).toEqual([]);
    expect(pickVerdict(findings)).toMatchObject({ severity: "ok", text: "Ready to print" });
  });

  it("keeps the toner reasons while the level is low or unknown", () => {
    for (const level of [5, null]) {
      const printer = printerOf("toner-empty");
      printer.supplies = printer.supplies.map((supply) => ({ ...supply, level }));
      expect(pickVerdict(runChecks(printer, [], FRESH)).text).toBe("Toner is empty");
    }
  });

  it("keeps other reasons when the level contradicts the toner ones", () => {
    const printer = printerOf("toner-empty");
    printer.supplies = printer.supplies.map((supply) => ({ ...supply, level: 100 }));
    printer.queues[0] = { ...printer.queues[0], reasons: [...printer.queues[0].reasons, "media-jam-error"] };
    const titles = runChecks(printer, [], FRESH)
      .filter((f) => f.severity !== "ok")
      .map((f) => f.title);
    expect(titles).toEqual(["Paper jam"]);
  });

  it("does not repeat a stopped queue as a printer reason", () => {
    const printer = printerOf("healthy");
    printer.queues[0] = { ...printer.queues[0], state: "stopped", reasons: ["paused"] };
    const findings = runChecks(printer, [], NOW);
    expect(findings.find((f) => f.title === "The queue is stopped")).toBeDefined();
    expect(findings.filter((f) => f.check === "printer-reasons")).toEqual([]);
  });
});

describe("pickVerdict", () => {
  const f = (category, severity, title) => ({ category, severity, title });

  it("takes the first error in category order, then the first in emission order", () => {
    const findings = [f("jobs", "error", "J"), f("device", "error", "D1"), f("device", "error", "D2")];
    expect(pickVerdict(findings)).toMatchObject({ severity: "error", text: "D1" });
  });

  it("falls back to warnings, then ok", () => {
    expect(pickVerdict([f("warnings", "warning", "W"), f("jobs", "ok", "x")])).toMatchObject({
      severity: "warning",
      text: "W",
    });
    expect(pickVerdict([])).toEqual({
      severity: "ok",
      text: "Ready to print",
      recommendation: null,
      steps: null,
      command: null,
      reportedAt: null,
    });
  });

  it("carries the Finding's recommendation, steps, command and time", () => {
    const finding = {
      ...f("queue", "error", "Q"),
      recommendation: "R",
      steps: ["a"],
      command: "c",
      reportedAt: STATE_CHANGED,
    };
    expect(pickVerdict([finding])).toEqual({
      severity: "error",
      text: "Q",
      recommendation: "R",
      steps: ["a"],
      command: "c",
      reportedAt: STATE_CHANGED,
    });
  });
});

describe("parseErrorLog input", () => {
  it("is used by diagnose", () => {
    expect(parseErrorLog(load("healthy").errorLog)).toHaveLength(2);
  });

  it("errors for an ippusb printer missing from ioreg", () => {
    const snapshot = load("healthy");
    snapshot.usb = "";
    snapshot.devices = snapshot.devices.replace(/usb:\/\/[^\s]+/, "ippusb://00000000-0000-1000-8000-000000000002");
    const printer = diagnose(snapshot, NOW).devices.find((p) => p.name.startsWith("Brother"));
    expect(printer.findings.some((f) => f.severity === "error" && f.title.includes("USB"))).toBe(true);
  });
});
