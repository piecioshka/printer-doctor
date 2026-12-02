const path = require("node:path");
const { collectSnapshot, fixtureSources } = require("../src/system/collect");
const { diagnose } = require("../src/diagnosis/diagnose");
const { load } = require("./helpers/load-snapshot");

const FIXTURES = path.join(__dirname, "fixtures");
const ok = (stdout) => ({ stdout, stderr: "", code: 0 });

describe("collectSnapshot", () => {
  const lpstat = ["device for A: usb://x/a", "device for B: usb://x/b", ""].join("\n");

  function fakeRun({ failQueue } = {}) {
    return async (cmd, args) => {
      if (cmd === "lpstat") return ok(lpstat);
      if (cmd === "ioreg") return ok("usb");
      if (cmd === "ipptool") {
        const queue = args[1].split("/").pop();
        if (queue === failQueue) return { stdout: "", stderr: "timeout", code: null };
        return ok(`${queue}:${path.basename(args[2])}`);
      }
      throw new Error(`unexpected ${cmd}`);
    };
  }

  it("collects every queue and records a failing queue as an error", async () => {
    const snapshot = await collectSnapshot({
      run: fakeRun({ failQueue: "A" }),
      readText: async () => "log",
      jobsRequestPath: "/x/get-jobs-all.test",
    });
    expect(snapshot.devices).toContain("device for A");
    expect(snapshot.usb).toBe("usb");
    expect(snapshot.errorLog).toBe("log");
    expect(snapshot.devicesError).toBeNull();
    expect(snapshot.queues.A.error).toBe("timeout");
    expect(snapshot.queues.B).toEqual({
      printer: "B:get-printer-attributes.test",
      jobs: "B:get-jobs-all.test",
      error: null,
    });
  });

  it("collects the default destination from lpstat -d", async () => {
    const run = async (cmd, args) =>
      cmd === "lpstat" && args[0] === "-d" ? ok("system default destination: A\n") : ok("");
    const snapshot = await collectSnapshot({ run, readText: async () => null, jobsRequestPath: "j" });
    expect(snapshot.defaultDestination).toBe("system default destination: A\n");
  });

  it("leaves the default destination unknown when lpstat -d fails", async () => {
    const run = async (cmd, args) =>
      cmd === "lpstat" && args[0] === "-d" ? { stdout: "", stderr: "x", code: 1 } : ok("");
    const snapshot = await collectSnapshot({ run, readText: async () => null, jobsRequestPath: "j" });
    expect(snapshot.defaultDestination).toBeNull();
  });

  it("maps an unreadable error log to null", async () => {
    const snapshot = await collectSnapshot({
      run: fakeRun(),
      readText: async () => null,
      jobsRequestPath: "/x/get-jobs-all.test",
    });
    expect(snapshot.errorLog).toBeNull();
  });

  it("parses lpstat output even when stdout is empty and the exit code is 1", async () => {
    const run = async (cmd) =>
      cmd === "lpstat" ? { stdout: "", stderr: "lpstat: No destinations added.\n", code: 1 } : ok("");
    const snapshot = await collectSnapshot({ run, readText: async () => null, jobsRequestPath: "j" });
    expect(snapshot.queues).toEqual({});
    expect(snapshot.devices).toContain("No destinations added");
    expect(snapshot.devicesError).toBeNull();
  });

  it("records an lpstat that did not answer", async () => {
    const run = async (cmd) => (cmd === "lpstat" ? { stdout: "", stderr: "timed out", code: null } : ok(""));
    const snapshot = await collectSnapshot({ run, readText: async () => null, jobsRequestPath: "j" });
    expect(snapshot.devicesError).toBe("timed out");
  });

  it("records an lpstat that failed for another reason than no printers", async () => {
    const run = async (cmd) =>
      cmd === "lpstat" ? { stdout: "", stderr: "lpstat: Bad file descriptor\n", code: 1 } : ok("");
    const snapshot = await collectSnapshot({ run, readText: async () => null, jobsRequestPath: "j" });
    expect(snapshot.devicesError).toBe("lpstat: Bad file descriptor");
  });

  it("names the exit code when a failing lpstat says nothing", async () => {
    const run = async (cmd) => (cmd === "lpstat" ? { stdout: "", stderr: "", code: 2 } : ok(""));
    const snapshot = await collectSnapshot({ run, readText: async () => null, jobsRequestPath: "j" });
    expect(snapshot.devicesError).toBe("lpstat exited with code 2");
  });

  it("keeps ipptool output when it exits non-zero", async () => {
    const run = async (cmd) =>
      cmd === "ipptool" ? { stdout: "attrs", stderr: "", code: 1 } : ok("device for A: usb://x\n");
    const snapshot = await collectSnapshot({ run, readText: async () => null, jobsRequestPath: "j" });
    expect(snapshot.queues.A).toEqual({ printer: "attrs", jobs: "attrs", error: null });
  });
});

describe("fixtureSources", () => {
  it.each(["toner-empty", "healthy", "unplugged", "queue-stopped", "held-job", "no-printers"])(
    "yields the same diagnosis as the file loader for %s",
    async (name) => {
      const sources = fixtureSources(path.join(FIXTURES, name));
      const snapshot = await collectSnapshot({ ...sources, jobsRequestPath: "get-jobs-all.test" });
      const now = new Date("2026-11-24T00:00:00+01:00");
      expect(diagnose(snapshot, now)).toEqual(diagnose(load(name), now));
    },
  );
});

describe("fixtureSources with a failing lpstat", () => {
  it("simulates lpstat failing from lpstat-v.error.txt", async () => {
    const sources = fixtureSources(path.join(FIXTURES, "cups-down"));
    const snapshot = await collectSnapshot({ ...sources, jobsRequestPath: "get-jobs-all.test" });
    expect(snapshot.devicesError).toBe("lpstat: Bad file descriptor");
    const result = diagnose(snapshot, new Date("2026-11-24T00:00:00+01:00"));
    expect(result.verdict).toMatchObject({
      severity: "error",
      text: "Could not list printers (the printing system did not respond)",
      detail: "lpstat: Bad file descriptor",
    });
  });
});
