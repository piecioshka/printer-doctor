const fs = require("node:fs");
const path = require("node:path");
const { parseIppTool } = require("../src/diagnosis/parse-ipptool");
const { parseLpstatDevices } = require("../src/diagnosis/parse-lpstat");
const { parseUsbDevices } = require("../src/diagnosis/parse-ioreg");
const { parseErrorLog } = require("../src/diagnosis/parse-cups-log");

const read = (name) => fs.readFileSync(path.join(__dirname, "fixtures", name), "utf8");

describe("parseIppTool", () => {
  test("reads printer attributes of the Brother", () => {
    const groups = parseIppTool(read("toner-empty/printer-Brother_HL_1210W_series.txt"));
    expect(groups[0]["marker-levels"]).toBe("0");
    expect(groups[0]["printer-state"]).toBe("idle");
    expect(groups[0]["printer-state-reasons"]).toContain("toner-empty-report");
    expect(groups[0]["status-code"]).toBeUndefined();
    expect(groups[0]["attributes-charset"]).toBeUndefined();
  });

  test("parses output marked [FAIL] that still prints attributes", () => {
    const groups = parseIppTool(read("toner-empty/printer-Canon_LiDE_400.txt"));
    expect(groups[0]["printer-state"]).toBe("idle");
    expect(groups[0]["printer-state-reasons"]).toBe("none");
  });

  test("splits groups on separators", () => {
    const groups = parseIppTool(read("toner-empty/jobs-Brother_HL_1210W_series.txt"));
    expect(groups.length).toBeGreaterThan(300);
    expect(groups.at(-1)["job-id"]).toBe("377");
    expect(groups.at(-1)["job-state"]).toBe("canceled");
  });

  test("does not split commas inside collections", () => {
    const text = "x\n        RECEIVED: 1 bytes in response\n        a (1setOf collection) = {b=1,c=2},{b=3}\n";
    expect(parseIppTool(text)).toEqual([{ a: ["{b=1,c=2}", "{b=3}"] }]);
  });

  test("returns nothing without a RECEIVED line", () => {
    expect(parseIppTool("")).toEqual([]);
  });
});

describe("parseLpstatDevices", () => {
  test("lists queues with their device URIs", () => {
    expect(parseLpstatDevices(read("toner-empty/lpstat-v.txt"))).toEqual([
      { queue: "Brother_HL_1210W_series", uri: "usb://Brother/HL-1210W%20series?serial=X00000A0B000000" },
      { queue: "Canon_LiDE_400", uri: "ippusb://00000000-0000-1000-8000-000000000001" },
    ]);
  });

  test("ignores other output", () => {
    expect(parseLpstatDevices("lpstat: No destinations added.\n")).toEqual([]);
  });
});

describe("parseUsbDevices", () => {
  test("finds the Brother and skips controllers", () => {
    const devices = parseUsbDevices(read("toner-empty/usb.txt"));
    expect(devices).toContainEqual({ vendor: "Brother", product: "HL-1210W series", serial: "X00000A0B000000" });
    expect(devices).toHaveLength(1);
  });

  test("serial is null when absent", () => {
    const text =
      '+-o Dev@1  <class IOUSBHostDevice>\n  | {\n  |   "USB Product Name" = "P"\n  |   "USB Vendor Name" = "V"\n  | }\n';
    expect(parseUsbDevices(text)).toEqual([{ vendor: "V", product: "P", serial: null }]);
  });
});

describe("parseErrorLog", () => {
  test("parses a job line", () => {
    const [entry] = parseErrorLog("E [23/Nov/2026:22:02:49 +0100] [Job 374] Unable to send data to printer.");
    expect(entry).toMatchObject({ level: "E", jobId: 374, message: "Unable to send data to printer." });
    expect(entry.time.toISOString()).toBe("2026-11-23T21:02:49.000Z");
  });

  test("parses a line without a job and skips junk", () => {
    const entries = parseErrorLog("junk\nW [01/Dec/2026:10:00:00 +0000] Something odd\n");
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ level: "W", jobId: null, message: "Something odd" });
  });

  test("reads the fixture", () => {
    expect(parseErrorLog(read("toner-empty/error_log.txt"))).toHaveLength(2);
  });
});
