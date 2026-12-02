const { test, expect } = require("@playwright/test");
const { launch, openPrinter } = require("./helpers");

let launched;

test.afterEach(async () => {
  await launched.app.close();
});

const checks = (page) => page.locator("#page-device details.checks");
const rows = (page) => checks(page).locator(".finding");

/** The Findings of the first printer, straight from the diagnosis. */
const diagnosis = (page, lang) =>
  page.evaluate(async (language) => {
    const result = await window.app.diagnose(language);
    return result.devices.find((device) => device.kind === "printer").findings;
  }, lang);

const refresh = async (page) => {
  const checkedAt = () => page.locator("#checked").getAttribute("data-checked-at");
  const before = await checkedAt();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(checkedAt).not.toBe(before);
};

test("one checks section lists errors, warnings, then passed, with matching counts", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { page } = launched;
  await openPrinter(page);
  await expect(checks(page)).toHaveCount(1);
  await expect(checks(page)).toHaveAttribute("open");

  const findings = await diagnosis(page, "en");
  const problems = findings.filter((finding) => finding.severity !== "ok").length;
  const passed = findings.filter((finding) => finding.severity === "ok").length;
  expect(problems).toBeGreaterThan(0);
  expect(passed).toBeGreaterThan(0);
  await expect(checks(page).locator("summary")).toHaveText(
    `Checks: ${problems} ${problems === 1 ? "problem" : "problems"}, ${passed} passed`,
  );
  await expect(checks(page)).toHaveAttribute("data-severity", "error");

  const severities = await rows(page).evaluateAll((nodes) => nodes.map((node) => node.dataset.severity));
  const rank = { error: 0, warning: 1, ok: 2 };
  expect(severities.length).toBe(problems + passed);
  expect(severities.map((severity) => rank[severity])).toEqual(
    [...severities.map((severity) => rank[severity])].sort((a, b) => a - b),
  );
  expect(severities).toContain("error");
  expect(severities).toContain("warning");
  expect(severities).toContain("ok");
});

test("collapsing hides every row and survives a refresh", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { page } = launched;
  await openPrinter(page);
  await expect(rows(page).first()).toBeVisible();
  await checks(page).locator("summary").click();
  await expect(checks(page)).not.toHaveAttribute("open");
  const count = await rows(page).count();
  for (let index = 0; index < count; index += 1) {
    await expect(rows(page).nth(index)).toBeHidden();
  }
  await refresh(page);
  await expect(checks(page)).not.toHaveAttribute("open");
  await expect(rows(page).first()).toBeHidden();

  await checks(page).locator("summary").click();
  await expect(rows(page).first()).toBeVisible();
  await refresh(page);
  await expect(checks(page)).toHaveAttribute("open");
});

test("rows are tinted by status, dense, and line up", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { page } = launched;
  await openPrinter(page);
  await expect(rows(page).first()).toBeVisible();
  const info = await rows(page).evaluateAll((nodes) =>
    nodes.map((node) => {
      const box = node.getBoundingClientRect();
      return {
        severity: node.dataset.severity,
        background: getComputedStyle(node).backgroundColor,
        top: box.top,
        bottom: box.bottom,
        date: Math.round(node.querySelector(".finding-date").getBoundingClientRect().x),
        title: Math.round(node.querySelector(".finding-title").getBoundingClientRect().x),
      };
    }),
  );
  const bySeverity = new Map();
  for (const row of info) {
    expect(row.background).not.toBe("rgba(0, 0, 0, 0)");
    expect(row.background).not.toBe("transparent");
    bySeverity.set(row.severity, row.background);
  }
  expect(bySeverity.size).toBe(3);
  expect(new Set(bySeverity.values()).size).toBe(3);
  for (let index = 1; index < info.length; index += 1) {
    expect(info[index].top - info[index - 1].bottom).toBeLessThanOrEqual(4);
  }
  expect(new Set(info.map((row) => row.date)).size).toBe(1);
  expect(new Set(info.map((row) => row.title)).size).toBe(1);
});

test("keeps the Polish wording and one text color for every title", async () => {
  launched = await launch({ fixtures: "healthy" });
  const { page } = launched;
  await page.locator(".language-toggle").click();
  await expect(page.locator("#refresh")).toHaveText("Odśwież");
  await openPrinter(page);
  const findings = await diagnosis(page, "pl");
  const passed = findings.filter((finding) => finding.severity === "ok");
  await expect(checks(page).locator("summary")).toHaveText(
    new RegExp(`^Sprawdzenia: \\d+ problem\\S*, ${passed.length} zaliczone$`),
  );
  // The label in the text color, the problems in red, the passed in green.
  const colors = await checks(page)
    .locator("summary")
    .evaluate((summary) =>
      [".checks-label", ".checks-problems", ".checks-passed"].map(
        (selector) => getComputedStyle(summary.querySelector(selector)).color,
      ),
    );
  expect(new Set(colors).size).toBe(3);
  expect(passed.map((finding) => finding.title)).toContain("Kolejka działa");
  const shown = await rows(page).locator(".finding-title").allTextContents();
  expect(shown).toEqual(expect.arrayContaining(passed.map((finding) => finding.title)));
});
