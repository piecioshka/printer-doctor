const { scanPage, scannerUuid, parseEvents, SCAN_PRESETS } = require("../src/system/scan");

const UUID = "00000000-0000-1000-8000-000000000001";
const lines = (...events) => `${events.map((event) => JSON.stringify(event)).join("\n")}\n`;

function setup(result) {
  const calls = [];
  const run = async (cmd, args, options) => {
    calls.push({ cmd, args, options });
    return { stdout: "", stderr: "", code: 0, ...result };
  };
  return { run, calls };
}

const base = { helperPath: "/x/scan-helper", outPath: "/home/Scan.pdf", uuid: UUID };

describe("scannerUuid", () => {
  it("reads the uuid from an ippusb URI", () => {
    expect(scannerUuid(`ippusb://${UUID}`)).toBe(UUID);
  });

  it("gives null for other URIs", () => {
    expect(scannerUuid("usb://Brother/HL-1210W%20series?serial=X")).toBeNull();
    expect(scannerUuid("ippusb://not-a-uuid")).toBeNull();
    expect(scannerUuid(undefined)).toBeNull();
  });
});

describe("parseEvents", () => {
  it("keeps the JSON lines and skips the rest", () => {
    expect(parseEvents('{"event":"ready"}\nnoise\n\n{"event":"done","path":"/a"}\n')).toEqual([
      { event: "ready" },
      { event: "done", path: "/a" },
    ]);
  });
});

describe("scanPage", () => {
  it("scans a document as a 300 dpi PDF from the scanner with that uuid", async () => {
    const { run, calls } = setup({ stdout: lines({ event: "ready" }, { event: "done", path: "/home/Scan.pdf" }) });
    await expect(scanPage({ ...base, run, kind: "document" })).resolves.toEqual({ path: "/home/Scan.pdf" });
    expect(calls).toHaveLength(1);
    expect(calls[0].cmd).toBe("/x/scan-helper");
    expect(calls[0].args).toEqual([
      "scan",
      "--out",
      "/home/Scan.pdf",
      "--format",
      "pdf",
      "--dpi",
      "300",
      "--timeout",
      "180",
      "--uuid",
      UUID,
    ]);
    // The scan takes far longer than the 10 s the read-only tools get.
    expect(calls[0].options.timeout).toBeGreaterThan(180_000);
  });

  it("scans a photo as a 600 dpi JPEG", async () => {
    const { run, calls } = setup({ stdout: lines({ event: "done", path: "/home/Scan.jpg" }) });
    await scanPage({ ...base, run, kind: "photo", outPath: "/home/Scan.jpg" });
    expect(calls[0].args).toEqual(expect.arrayContaining(["--format", "jpeg", "--dpi", "600"]));
    expect(SCAN_PRESETS.photo.extension).toBe("jpg");
  });

  it("finds the scanner by name when the queue has no uuid", async () => {
    const { run, calls } = setup({ stdout: lines({ event: "done", path: "/home/Scan.pdf" }) });
    await scanPage({ ...base, run, kind: "document", uuid: null, name: "Canon LiDE 400" });
    expect(calls[0].args.slice(-2)).toEqual(["--name", "Canon LiDE 400"]);
    expect(calls[0].args).not.toContain("--uuid");
  });

  it("passes on the code and message the helper failed with", async () => {
    const { run } = setup({
      code: 1,
      stdout: lines({ event: "found" }, { event: "error", code: "notFound", message: "The scanner did not answer" }),
    });
    await expect(scanPage({ ...base, run, kind: "document" })).rejects.toMatchObject({
      code: "notFound",
      message: "The scanner did not answer",
    });
  });

  it("fails with the helper code when the helper could not run", async () => {
    const { run } = setup({ code: null, stderr: "spawn /x/scan-helper ENOENT" });
    await expect(scanPage({ ...base, run, kind: "document" })).rejects.toMatchObject({
      code: "helper",
      message: "spawn /x/scan-helper ENOENT",
    });
  });

  it("refuses an unknown kind without running anything", async () => {
    const { run, calls } = setup({});
    await expect(scanPage({ ...base, run, kind: "poster" })).rejects.toMatchObject({ code: "badKind" });
    expect(calls).toHaveLength(0);
  });
});
