const { printTestPage, parseJobId } = require("../src/system/test-page");

const ok = (stdout) => ({ stdout, stderr: "", code: 0 });
const jobText = (state) =>
  `    Get job\n        RECEIVED: 100 bytes in response\n        job-state (enum) = ${state}\n`;
const printerText =
  "    Get\n        RECEIVED: 10 bytes in response\n        printer-state-reasons (1setOf keyword) = toner-empty-report,media-low\n";

function setup({ states, lpResult, commands = null }) {
  const calls = [];
  let polls = 0;
  const run = async (cmd, args) => {
    calls.push([cmd, args]);
    if (cmd === "lp" && args.includes("-o")) return ok("request id is Brother_HL_1210W_series-413 (0 file(s))\n");
    if (cmd === "lp") return lpResult ?? ok("request id is Brother_HL_1210W_series-412 (1 file(s))\n");
    if (cmd === "ipptool" && args.includes("jobreq")) {
      const state = states[Math.min(polls, states.length - 1)];
      polls += 1;
      return ok(jobText(state));
    }
    if (cmd === "ipptool" && commands) {
      return ok(`${printerText}        printer-commands (1setOf keyword) = ${commands}\n`);
    }
    if (cmd === "ipptool") return ok(printerText);
    throw new Error(`unexpected ${cmd}`);
  };
  let clock = 0;
  const sleeps = [];
  const sleep = async (ms) => {
    sleeps.push(ms);
    clock += ms;
  };
  return { run, calls, sleeps, now: () => clock, sleep };
}

const base = {
  queue: "Brother_HL_1210W_series",
  pdfPath: "/x/test-page.pdf",
  requests: { job: "jobreq", printer: "printerreq" },
};

describe("parseJobId", () => {
  it("reads the job number from the lp answer", () => {
    expect(parseJobId("request id is Brother_HL_1210W_series-412 (1 file(s))\n")).toBe(412);
    expect(parseJobId("nonsense")).toBeNull();
  });
});

describe("printTestPage", () => {
  it("runs exactly lp -d <queue> <pdf> without a shell and follows the job", async () => {
    const env = setup({ states: ["processing", "processing", "completed"] });
    const result = await printTestPage({ ...base, ...env });
    expect(env.calls[0]).toEqual(["lp", ["-d", "Brother_HL_1210W_series", "/x/test-page.pdf"]]);
    expect(env.calls[1][0]).toBe("ipptool");
    expect(env.calls[1][1]).toEqual(
      expect.arrayContaining(["jobid=412", "ipp://localhost/printers/Brother_HL_1210W_series"]),
    );
    expect(env.sleeps).toEqual([2000, 2000, 2000]);
    expect(result).toEqual({ jobId: 412, state: "completed", reasons: ["toner-empty-report", "media-low"] });
  });

  it("stops on an aborted job", async () => {
    const env = setup({ states: ["aborted"] });
    expect((await printTestPage({ ...base, ...env })).state).toBe("aborted");
  });

  it("gives up after 60 seconds", async () => {
    const env = setup({ states: ["processing"] });
    const result = await printTestPage({ ...base, ...env });
    expect(result.state).toBe("timed-out");
    expect(env.sleeps.reduce((sum, ms) => sum + ms, 0)).toBe(60_000);
  });

  it("rejects when lp fails", async () => {
    const env = setup({ states: ["completed"], lpResult: { stdout: "", stderr: "lp: boom", code: 1 } });
    await expect(printTestPage({ ...base, ...env })).rejects.toMatchObject({ code: "lp", message: "lp: boom" });
  });

  it("rejects when lp does not report a job id", async () => {
    const env = setup({ states: ["completed"], lpResult: ok("what\n") });
    await expect(printTestPage({ ...base, ...env })).rejects.toMatchObject({ code: "noJobId" });
  });

  it("gives a code to an lp failure without a message", async () => {
    const env = setup({ states: ["completed"], lpResult: { stdout: "", stderr: "", code: 1 } });
    await expect(printTestPage({ ...base, ...env })).rejects.toMatchObject({ code: "lpSilent" });
  });

  it("asks for the supply levels after a completed page when the driver can report them", async () => {
    const env = setup({ states: ["completed"], commands: "ReportLevels,PrintSelfTestPage" });
    const result = await printTestPage({ ...base, ...env, reportLevelsPath: "/x/report-levels.command" });
    const lps = env.calls.filter(([cmd]) => cmd === "lp");
    expect(lps[1]).toEqual([
      "lp",
      [
        "-d",
        "Brother_HL_1210W_series",
        "-o",
        "document-format=application/vnd.cups-command",
        "/x/report-levels.command",
      ],
    ]);
    expect(env.calls.some(([cmd, args]) => cmd === "ipptool" && args.includes("jobid=413"))).toBe(true);
    expect(result).toMatchObject({ jobId: 412, state: "completed" });
  });

  it("skips the level report when the driver cannot do it or the page did not complete", async () => {
    for (const env of [
      setup({ states: ["completed"], commands: "PrintSelfTestPage" }),
      setup({ states: ["aborted"], commands: "ReportLevels" }),
    ]) {
      await printTestPage({ ...base, ...env, reportLevelsPath: "/x/report-levels.command" });
      expect(env.calls.filter(([cmd]) => cmd === "lp")).toHaveLength(1);
    }
  });

  it("refuses an empty queue name", async () => {
    const env = setup({ states: ["completed"] });
    await expect(printTestPage({ ...base, ...env, queue: "" })).rejects.toMatchObject({ code: "noQueue" });
    expect(env.calls).toHaveLength(0);
  });
});
