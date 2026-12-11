const { test, expect } = require("@playwright/test");
const { launch, openPrinter } = require("./helpers");

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;
const REPORTED_PATTERN = /^Reported \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;

let launched;

test.afterEach(async () => {
  await launched.app.close();
});

test("shows an empty toner as an error with an empty meter", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { page } = launched;
  await openPrinter(page);
  const verdict = page.locator(".printer .verdict");
  await expect(verdict).toContainText("Toner is empty");
  await expect(verdict).toHaveAttribute("data-severity", "error");
  const meter = page.locator("meter.meter").first();
  await expect(meter).toHaveJSProperty("value", 0);
  await expect(page.getByRole("meter", { name: "Black" })).toBeVisible();
  await expect(page.locator(".supply-time").first()).toHaveText(REPORTED_PATTERN);
  const rows = await page.locator(".printer .jobs tbody tr").count();
  expect(rows).toBeGreaterThan(0);
  expect(rows).toBeLessThanOrEqual(20);
});

test("formats every date as YYYY-MM-DD HH:mm", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { page } = launched;
  await openPrinter(page);
  await expect(page.locator("#checked")).toContainText("Checked");
  const checked = (await page.locator("#checked").textContent()).replace("Checked ", "");
  expect(checked).toMatch(DATE_PATTERN);
  await expect(page.locator(".printer").first()).toBeVisible();
  const created = await page.locator(".printer .jobs tbody tr td:nth-child(4)").allTextContents();
  expect(created.length).toBeGreaterThan(0);
  for (const text of created) {
    expect(text).toMatch(DATE_PATTERN);
  }
});

test("offers the command that resumes a stopped queue", async () => {
  launched = await launch({ fixtures: "queue-stopped" });
  const { page } = launched;
  await openPrinter(page);
  // The Verdict comes from the same Finding, so the banner offers the command too.
  await expect(page.locator(".printer .verdict code")).toHaveText("cupsenable Brother_HL_1210W_series");
  await expect(page.locator(".finding code", { hasText: "cupsenable Brother_HL_1210W_series" })).toBeVisible();
});

test("says when no printers are set up", async () => {
  launched = await launch({ fixtures: "no-printers" });
  await expect(launched.page.locator("#verdict")).toContainText("No printers are set up");
});

test("shows a busy state while refreshing", async () => {
  launched = await launch({ fixtures: "healthy" });
  const { page } = launched;
  const button = page.locator("#refresh");
  await expect(button).toHaveText("Refresh devices");
  await expect(page.locator("#checked")).toHaveAttribute("data-checked-at", /.+/);
  // The diagnosis is fast, so record every state the button goes through.
  await page.evaluate(() => {
    const target = document.getElementById("refresh");
    window.__states = [];
    const record = () =>
      window.__states.push({
        text: target.textContent.trim(),
        busy: target.getAttribute("aria-busy"),
        disabled: target.disabled,
      });
    new MutationObserver(record).observe(target, {
      attributes: true,
      childList: true,
      characterData: true,
      subtree: true,
    });
  });
  await button.click();
  await expect(button).toHaveText("Refresh devices");
  const states = await page.evaluate(() => window.__states);
  expect(states).toContainEqual({ text: "Refreshing devices…", busy: "true", disabled: true });
  await expect(button).not.toHaveAttribute("aria-busy", "true");
  await expect(button).toBeEnabled();
});

test("refreshes when the window gets focus", async () => {
  launched = await launch({ fixtures: "healthy" });
  const { page } = launched;
  const checked = page.locator("#checked");
  await expect(checked).toHaveAttribute("data-checked-at", /.+/);
  const before = await checked.getAttribute("data-checked-at");
  await page.waitForTimeout(20);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(() => checked.getAttribute("data-checked-at")).not.toBe(before);
});

test("lists errors before warnings", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { page } = launched;
  await openPrinter(page);
  await expect(page.locator(".printer .finding").first()).toBeVisible();
  const severities = await page
    .locator(".printer")
    .first()
    .locator(".finding")
    .evaluateAll((nodes) => nodes.map((n) => n.dataset.severity));
  expect(severities[0]).toBe("error");
  expect(severities).toContain("warning");
  expect(severities.lastIndexOf("error")).toBeLessThan(severities.indexOf("warning"));
});

test("shows the verdict with what to do, the steps and when the printer reported it", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { page } = launched;
  // The problem of a device is told on its tab; the Overview keeps only the status tag of its row.
  await expect(page.locator("#devices .device-row-summary").first()).toHaveText("Toner is empty");
  await expect(page.locator("#verdict")).toBeEmpty();
  await expect(page.locator("#verdict")).toBeHidden();
  await openPrinter(page);
  const verdict = page.locator(".printer .verdict");
  await expect(verdict.locator(".verdict-text")).toHaveText("Toner is empty");
  await expect(verdict.locator(".verdict-recommendation")).toHaveText("Replace the toner cartridge.");
  await expect(verdict.locator("ol.verdict-steps > li")).toHaveCount(7);
  await expect(verdict.locator("ol.verdict-steps > li").first()).toHaveText(
    "Buy a new cartridge of the model printed on the old one.",
  );
  await expect(verdict.locator(".verdict-time")).toHaveText(REPORTED_PATTERN);
});

test("dates every printer-reported finding and warns that the status is old", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { page } = launched;
  await openPrinter(page);
  const toner = page.locator(".finding", { hasText: "Toner is empty" });
  await expect(toner.locator(".finding-date")).toHaveText(DATE_PATTERN);
  await expect(toner.locator(".finding-date")).toHaveAttribute("title", "Reported");
  await expect(
    page.locator(".finding", { hasText: /The printer status is from \d{4}-\d{2}-\d{2} \d{2}:\d{2}/ }),
  ).toHaveCount(1);
  await expect(page.locator(".finding", { hasText: "Toner is low" })).toHaveCount(0);
});

test("shows no banner when everything is ready, only the status tag in the device row", async () => {
  launched = await launch({ fixtures: "ready" });
  const { page } = launched;
  const rows = page.locator("#devices .device-row");
  await expect(rows).toHaveCount(2);
  const tag = rows.nth(0).locator(".device-row-summary");
  await expect(tag).toHaveText("Ready to print");
  await expect(tag).toHaveClass(/\bbadge\b/);
  await expect(tag).toHaveAttribute("data-severity", "ok");
  await expect(page.locator("#verdict")).toBeEmpty();
  await expect(page.locator("#verdict")).toBeHidden();
  await expect(rows.nth(1).locator(".device-row-summary")).toHaveText("Ready to scan");
  await expect(page.locator(".printer .verdict")).toHaveCount(0);
});

test("lists every device on the Overview, scanners too", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { page } = launched;
  const rows = page.locator("#devices .device-row");
  await expect(rows).toHaveCount(2);
  await expect(rows.locator(".device-row-name")).toHaveText(["Brother HL-1210W series", "Canon LiDE 400"]);
  await expect(rows.nth(1).locator(".device-row-summary")).toHaveText("The scanner is not connected over USB");
  await expect(page.locator(".printer")).toHaveCount(0);
});

test("highlights an Overview row under the pointer", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { page } = launched;
  const row = page.locator("#devices .device-row").first();
  const background = () => row.evaluate((node) => getComputedStyle(node).backgroundColor);
  await expect(row).toBeVisible();
  const idle = await background();
  await row.hover();
  await expect.poll(background).not.toBe(idle);
});

test("offers to release a held job one by one", async () => {
  launched = await launch({ fixtures: "held-job" });
  const { page } = launched;
  await openPrinter(page);
  await expect(
    page.locator(".finding code", { hasText: "lp -i Brother_HL_1210W_series-99999 -H resume" }),
  ).toBeVisible();
  await expect(page.locator("code", { hasText: "cancel -a" })).toHaveCount(0);
});

test("says the printer list could not be read when lpstat fails", async () => {
  launched = await launch({ fixtures: "cups-down" });
  const verdict = launched.page.locator("#verdict");
  await expect(verdict.locator(".verdict-text")).toHaveText(
    "Could not list printers (the printing system did not respond)",
  );
  await expect(verdict.locator(".verdict-detail")).toHaveText("lpstat: Bad file descriptor");
});

test("shows the job id when a job has no name, the log time and the newest 20 jobs", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { page } = launched;
  await openPrinter(page);
  await expect(page.locator(".printer").first()).toBeVisible();
  const texts = await page.evaluate(() => {
    const printer = {
      name: "Test",
      serial: null,
      verdict: { severity: "warning", text: "W" },
      supplies: [],
      findings: [
        {
          severity: "warning",
          title: "The CUPS log has recent errors",
          detail: "x",
          recommendation: null,
          command: null,
          steps: null,
          reportedAt: null,
          loggedAt: "2026-11-23T21:10:11.000Z",
        },
      ],
      queues: [
        {
          name: "Q",
          connection: "usb",
          jobs: Array.from({ length: 25 }, (_, i) => ({
            id: 100 - i,
            name: i === 1 ? "Letter" : null,
            state: "completed",
            pagesPrinted: 1,
            createdAt: null,
          })),
        },
      ],
    };
    const card = window.View.renderPrinter(printer, new Set());
    return {
      logged: card.querySelector(".finding-date").textContent,
      loggedTitle: card.querySelector(".finding-date").title,
      jobs: [...card.querySelectorAll(".jobs tbody tr td:first-child")].map((td) => td.textContent),
    };
  });
  expect(texts.logged).toMatch(DATE_PATTERN);
  expect(texts.loggedTitle).toBe("Logged");
  expect(texts.jobs).toHaveLength(20);
  expect(texts.jobs.slice(0, 3)).toEqual(["#100", "Letter", "#98"]);
});

test("clears the old diagnosis when a refresh fails", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { app, page } = launched;
  await openPrinter(page);
  await expect(page.locator(".printer")).toHaveCount(1);
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler("diagnosis:run");
    ipcMain.handle("diagnosis:run", () => {
      throw new Error("boom");
    });
  });
  // The window gets focus on the device page: the failed refresh sends us back to the Overview.
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator("#verdict .verdict-text")).toHaveText("Could not run the diagnosis");
  await expect(page.locator(".printer")).toHaveCount(0);
  await expect(page.locator("#page-home")).toBeVisible();
  await expect(page.locator("#devices .device-row")).toHaveCount(0);
  await expect(page.locator("#checked")).toHaveText("");
});

test("uses no inline styles", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { page } = launched;
  await openPrinter(page);
  await expect(page.locator(".printer")).toHaveCount(1);
  await expect(page.locator("[style]")).toHaveCount(0);
});

test("colors the job states: completed green, held amber, the rest by their tone", async () => {
  launched = await launch({ fixtures: "held-job" });
  const { page } = launched;
  await openPrinter(page);
  await page.locator(".printer .queue-summary").first().click();
  const cells = page.locator(".printer .jobs tbody td.job-state");
  await expect(cells.first()).toBeVisible();
  const colors = await cells.evaluateAll((nodes) =>
    Object.fromEntries(nodes.map((node) => [node.title, getComputedStyle(node).color])),
  );
  const text = await page
    .locator(".printer .jobs tbody td")
    .first()
    .evaluate((td) => getComputedStyle(td).color);
  expect(colors.completed).toBeDefined();
  expect(colors["pending-held"]).toBeDefined();
  expect(new Set([text, colors.completed, colors["pending-held"]]).size).toBe(3);
  await expect(cells.filter({ hasText: "Completed" }).first()).toHaveAttribute("data-tone", "ok");
  await expect(cells.filter({ hasText: "Held" }).first()).toHaveAttribute("data-tone", "warning");
});
