const path = require("node:path");
const { probeScanner } = require("../src/system/scan-probe");
const { fixtureSources } = require("../src/system/collect");

const UUID = "00000000-0000-1000-8000-000000000001";
const FIXTURES = path.join(__dirname, "fixtures");

function setup(result) {
  const calls = [];
  const run = async (cmd, args, options) => {
    calls.push({ cmd, args, options });
    return { stdout: "", stderr: "", code: 0, ...result };
  };
  return { run, calls };
}

describe("probeScanner", () => {
  it("asks the scanner with that uuid and reads its glass and highest resolution", async () => {
    const event = { event: "probe", name: "Acme Scan", width: 8.5, height: 11.7, resolutions: [300, 4800, 600] };
    const { run, calls } = setup({ stdout: `{"event":"ready"}\n${JSON.stringify(event)}\n` });
    await expect(probeScanner({ run, helperPath: "/x/scan-helper", uuid: UUID, name: "Acme Scan" })).resolves.toEqual({
      status: "ok",
      widthMm: 216,
      heightMm: 297,
      maxDpi: 4800,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].cmd).toBe("/x/scan-helper");
    expect(calls[0].args).toEqual(["probe", "--uuid", UUID]);
    // Opening a session takes longer than the 10 s the read-only tools get.
    expect(calls[0].options.timeout).toBeGreaterThan(12_000);
  });

  it("finds the scanner by name when the queue has no uuid", async () => {
    const { run, calls } = setup({ stdout: '{"event":"probe"}\n' });
    await expect(probeScanner({ run, helperPath: "/x/scan-helper", name: "Acme Scan" })).resolves.toEqual({
      status: "ok",
      widthMm: null,
      heightMm: null,
      maxDpi: null,
    });
    expect(calls[0].args).toEqual(["probe", "--name", "Acme Scan"]);
  });

  it("gives the helper's error code and message when the scanner did not get that far", async () => {
    const { run } = setup({ stdout: '{"event":"error","code":"open","message":"In use"}\n', code: 1 });
    await expect(probeScanner({ run, helperPath: "/x/scan-helper", uuid: UUID })).resolves.toEqual({
      status: "open",
      message: "In use",
    });
  });

  it("knows nothing when the helper did not answer", async () => {
    const { run } = setup({ stdout: "", stderr: "spawn ENOENT", code: null });
    await expect(probeScanner({ run, helperPath: "/x/scan-helper", uuid: UUID })).resolves.toBeNull();
  });

  it("is answered from scan-probe.txt in fixture mode, and by nothing without that file", async () => {
    const ready = fixtureSources(path.join(FIXTURES, "ready"));
    await expect(probeScanner({ run: ready.run, helperPath: "/x/scan-helper", uuid: UUID })).resolves.toMatchObject({
      status: "ok",
      maxDpi: 4800,
    });
    const busy = fixtureSources(path.join(FIXTURES, "scanner-busy"));
    await expect(probeScanner({ run: busy.run, helperPath: "/x/scan-helper", uuid: UUID })).resolves.toMatchObject({
      status: "open",
    });
    const none = fixtureSources(path.join(FIXTURES, "healthy"));
    await expect(probeScanner({ run: none.run, helperPath: "/x/scan-helper", uuid: UUID })).resolves.toBeNull();
  });
});
