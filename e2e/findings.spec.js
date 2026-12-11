const { test, expect } = require("@playwright/test");
const { launch, openPrinter, switchLanguage } = require("./helpers");

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;

let launched;

test.afterEach(async () => {
  await launched.app.close();
});

async function cellBoxes(row) {
  const names = ["date", "title", "recommendation", "code"];
  const boxes = {};
  for (const name of names) {
    boxes[name] = await row.locator(`.finding-${name}`).boundingBox();
  }
  return boxes;
}

test("shows each finding as a full-width row with aligned columns", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { page } = launched;
  await openPrinter(page);
  const rows = page.locator('.printer .checks-list > .finding:not([data-severity="ok"])');
  await expect(rows.first()).toBeVisible();
  const count = await rows.count();
  expect(count).toBeGreaterThan(0);

  const listWidth = await page
    .locator(".finding-list")
    .first()
    .evaluate((node) => node.offsetWidth);
  const dateXs = [];
  for (let index = 0; index < count; index += 1) {
    const row = rows.nth(index);
    const cells = await row.locator(":scope > *").evaluateAll((nodes) => nodes.map((node) => node.className));
    expect(cells.map((name) => name.split(" ")[0])).toEqual([
      "finding-date",
      "finding-title",
      "finding-recommendation",
      "finding-code",
    ]);
    expect(Math.abs((await row.evaluate((node) => node.offsetWidth)) - listWidth)).toBeLessThanOrEqual(1);
    const date = (await row.locator(".finding-date").textContent()).trim();
    if (date) {
      expect(date).toMatch(DATE_PATTERN);
    }
    const boxes = await cellBoxes(row);
    dateXs.push(boxes.date.x);
    expect(boxes.title.x).toBeGreaterThan(boxes.date.x);
    expect(boxes.recommendation.x).toBeGreaterThan(boxes.title.x);
    expect(boxes.code.x).toBeGreaterThan(boxes.recommendation.x);
  }
  expect(new Set(dateXs).size).toBe(1);
  await expect(rows.first().locator(".finding-date")).toHaveText(DATE_PATTERN);
  await expect(rows.first().locator(".finding-code")).not.toHaveText("");
  await expect(page.locator(".finding-time")).toHaveCount(0);
});

test("keeps column alignment for a finding without date and code", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { page } = launched;
  await openPrinter(page);
  await expect(page.locator(".printer .finding").first()).toBeVisible();
  await page.evaluate(() => {
    const card = window.View.renderPrinter(
      {
        name: "Synthetic",
        serial: null,
        verdict: { severity: "warning", text: "x" },
        supplies: [],
        queues: [],
        findings: [
          {
            severity: "warning",
            title: "Bare finding",
            detail: "",
            recommendation: "Do something",
            command: null,
            reportedAt: null,
            loggedAt: null,
            code: null,
          },
          {
            severity: "error",
            title: "Full finding",
            detail: "",
            recommendation: "Do something else",
            command: null,
            reportedAt: "2026-11-23T21:10:11.000Z",
            loggedAt: null,
            code: "toner-empty-report",
          },
        ],
      },
      new Set(),
    );
    document.body.append(card);
  });
  const rows = page.locator(".printer", { hasText: "Synthetic" }).locator(".finding");
  await expect(rows).toHaveCount(2);
  const row = rows.filter({ hasText: "Bare finding" });
  await expect(row.locator(".finding-date")).toHaveText("");
  await expect(row.locator(".finding-code")).toHaveText("");
  await expect(row).not.toContainText(/null|undefined/);
  // Each list sizes its own columns, so compare with a full row of the same list.
  const offsets = async (locator) => {
    const rowBox = await locator.boundingBox();
    const boxes = await cellBoxes(locator);
    return [boxes.date.x, boxes.title.x, boxes.recommendation.x].map((x) => Math.round(x - rowBox.x));
  };
  expect(await offsets(row)).toEqual(await offsets(rows.filter({ hasText: "Full finding" })));
});

test("moves the code below the title in a narrow window", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { app, page } = launched;
  await openPrinter(page);
  await expect(page.locator(".printer .finding").first()).toBeVisible();
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setSize(640, 800);
  });
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBeLessThanOrEqual(640);
  const boxes = await cellBoxes(page.locator(".printer .finding").first());
  expect(boxes.code.y).toBeGreaterThan(boxes.title.y);
});

test("shows the detail for findings without a code and hides it for coded ones", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { page } = launched;
  await openPrinter(page);
  const rows = page.locator('.printer .checks-list > .finding:not([data-severity="ok"])');
  await expect(rows.first()).toBeVisible();
  const infos = await rows.evaluateAll((nodes) =>
    nodes.map((node) => ({
      code: node.querySelector(".finding-code").textContent,
      title: node.title,
      detail: node.querySelector(".finding-detail")?.textContent ?? null,
    })),
  );
  expect(infos.some((info) => info.code)).toBe(true);
  expect(infos.some((info) => !info.code && info.title)).toBe(true);
  for (const info of infos) {
    if (info.code) {
      expect(info.detail).toBeNull();
    } else if (info.title) {
      expect(info.detail).toBe(info.title);
    }
  }
});

/** Sizes the window to 1440 px wide and waits for the renderer to follow. */
async function wideWindow(app, page) {
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setSize(1440, 900);
  });
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(1440);
}

/**
 * Per row of the device page (problems and passed checks): whether the code is cut, how many lines
 * the title's text takes and how much wider it is than its cell, and the date's x. A title wraps
 * instead of overflowing, so its lines are counted on the text itself.
 */
function measureRows(page) {
  return page.locator("#page-device .finding").evaluateAll((rows) =>
    rows.map((row) => {
      const code = row.querySelector(".finding-code");
      const title = row.querySelector(".finding-title");
      const text = document.createRange();
      text.selectNodeContents(title);
      const lineHeight = parseFloat(getComputedStyle(title).lineHeight);
      return {
        code: code.textContent,
        codeCut: code.scrollWidth > code.clientWidth,
        title: title.textContent,
        titleLines: new Set([...text.getClientRects()].map((rect) => Math.round(rect.top))).size,
        titleOverflow: text.getBoundingClientRect().width - title.clientWidth,
        titleExtra: Math.abs(title.getBoundingClientRect().height - lineHeight),
        dateX: row.querySelector(".finding-date").getBoundingClientRect().x,
      };
    }),
  );
}

for (const [fixtures, lang] of [
  ["toner-empty", "en"],
  ["toner-empty", "pl"],
  ["unplugged", "en"],
  ["unplugged", "pl"],
]) {
  test(`shows codes in full and titles on one line at 1440 px (${fixtures}, ${lang})`, async () => {
    launched = await launch({ fixtures });
    const { app, page } = launched;
    if (lang === "pl") {
      await switchLanguage(page, "pl");
      await expect(page.locator("html")).toHaveAttribute("lang", "pl");
    }
    await wideWindow(app, page);
    await openPrinter(page);
    await expect(page.locator(".printer .finding").first()).toBeVisible();
    // Wait for the diagnosis in the chosen language; passed rows share the columns of the problems.
    await expect(page.locator(".printer .checks-summary")).toHaveText(lang === "pl" ? /^Sprawdzenia: / : /^Checks: /);
    await expect(page.locator(".checks-list .finding[data-severity='ok']").first()).toBeVisible();
    const rows = await measureRows(page);
    expect(rows.length).toBeGreaterThan(3);
    if (lang === "pl") {
      // The longest passed title in Polish.
      expect(rows.map((row) => row.title)).toContain("Brak wstrzymanych i utkniętych zadań");
    }
    for (const row of rows) {
      expect(row.codeCut, row.code).toBe(false);
      expect(row.titleLines, row.title).toBe(1);
      expect(row.titleOverflow, row.title).toBeLessThanOrEqual(1);
      expect(row.titleExtra, row.title).toBeLessThanOrEqual(2);
    }
    expect(new Set(rows.map((row) => row.dateX)).size).toBe(1);
  });
}

test("shows a 40-character printer code in full at 1440 px", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { app, page } = launched;
  await wideWindow(app, page);
  await openPrinter(page);
  const long = "com.brother.marker-supply-empty-warning";
  expect(long.length).toBeGreaterThanOrEqual(39);
  // A synthetic printer on the real device page, so it gets the real width.
  await page.evaluate((code) => {
    const card = window.View.renderPrinter(
      {
        name: "Synthetic",
        serial: null,
        verdict: { severity: "error", text: "x" },
        supplies: [],
        queues: [],
        findings: [
          {
            severity: "error",
            title: "A supply is empty",
            detail: "",
            recommendation: "Replace the empty supply.",
            command: null,
            reportedAt: "2026-11-23T21:10:11.000Z",
            loggedAt: null,
            code,
          },
        ],
      },
      new Set(),
    );
    document.getElementById("page-device").append(card);
  }, long);
  const code = page.locator(".printer", { hasText: "Synthetic" }).locator(".finding-code");
  await expect(code).toHaveText(long);
  expect(await code.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  await expect(code).toHaveAttribute("title", long);
});
