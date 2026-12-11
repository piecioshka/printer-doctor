const { diagnose } = require("../src/diagnosis/diagnose");
const { load } = require("./helpers/load-snapshot");

const NOW = new Date("2026-11-24T00:00:00+01:00");
const SCANNER = "Canon_LiDE_400";
const OK = { status: "ok", widthMm: 216, heightMm: 297, maxDpi: 4800 };

function scannerOf(scenario, probe, lang) {
  const snapshot = load(scenario);
  snapshot.scanProbes = probe === undefined ? undefined : { [SCANNER]: probe };
  return diagnose(snapshot, NOW, lang).devices.find((device) => device.kind === "scanner");
}
const checks = (scanner) => scanner.findings.map((finding) => [finding.check, finding.severity]);

describe("scanner checks", () => {
  it("passes every check for a scanner that is on USB and describes itself", () => {
    const scanner = scannerOf("ready", OK);
    expect(checks(scanner)).toEqual([
      ["usb-connection", "ok"],
      ["scanner-listed", "ok"],
      ["scanner-answers", "ok"],
    ]);
    expect(scanner.findings[2]).toMatchObject({
      title: "The scanner answers",
      detail: "glass 216 × 297 mm, up to 4800 dpi",
    });
    expect(scanner.verdict).toMatchObject({ severity: "ok", text: "Ready to scan" });
    expect(scanner.capabilities).toEqual({ widthMm: 216, heightMm: 297, maxDpi: 4800 });
  });

  it("only checks USB when the scanner was not asked", () => {
    const scanner = scannerOf("ready");
    expect(checks(scanner)).toEqual([["usb-connection", "ok"]]);
    expect(scanner.verdict).toMatchObject({ severity: "ok", text: "Ready to scan" });
    expect(scanner.capabilities).toBeNull();
    expect(checks(scannerOf("ready", null))).toEqual([["usb-connection", "ok"]]);
  });

  it("says macOS does not offer a scanner that is on USB but not listed for scanning", () => {
    const scanner = scannerOf("ready", { status: "notFound", message: "The scanner did not answer" });
    expect(checks(scanner)).toEqual([
      ["usb-connection", "ok"],
      ["scanner-listed", "error"],
    ]);
    expect(scanner.verdict).toMatchObject({
      severity: "error",
      text: "macOS does not offer this scanner for scanning",
      recommendation: "Unplug the scanner and plug it in again",
    });
  });

  it("says the scanner does not answer, with what the system said, when no session opens", () => {
    const scanner = scannerOf("ready", { status: "open", message: "In use" });
    expect(checks(scanner)).toEqual([
      ["usb-connection", "ok"],
      ["scanner-listed", "ok"],
      ["scanner-answers", "error"],
    ]);
    expect(scanner.findings[2]).toMatchObject({ title: "The scanner does not answer", detail: "In use" });
    expect(scanner.verdict).toMatchObject({
      severity: "error",
      text: "The scanner does not answer",
      recommendation: "Close other apps that use the scanner, then unplug it and plug it in again",
    });
    expect(scanner.capabilities).toBeNull();
  });

  it("words a scanner that never described itself", () => {
    const scanner = scannerOf("ready", { status: "timeout", message: "x" });
    expect(scanner.findings[2].detail).toBe("The scanner did not describe itself in time.");
  });

  it("ignores an answer for a scanner that is off USB", () => {
    const scanner = scannerOf("toner-empty", OK);
    expect(checks(scanner)).toEqual([["usb-connection", "error"]]);
    expect(scanner.verdict).toMatchObject({ severity: "error", text: "The scanner is not connected over USB" });
  });

  it("never lets a failing scanner decide the overall verdict", () => {
    const snapshot = load("ready");
    snapshot.scanProbes = { [SCANNER]: { status: "open", message: "In use" } };
    expect(diagnose(snapshot, NOW).verdict.severity).toBe("ok");
  });

  it("speaks Polish", () => {
    const scanner = scannerOf("ready", { status: "open", message: "In use" }, "pl");
    expect(scanner.findings.map((finding) => finding.title)).toEqual([
      "Skaner jest podłączony przez USB",
      "macOS udostępnia skaner do skanowania",
      "Skaner nie odpowiada",
    ]);
  });
});
