const { test, expect } = require("@playwright/test");
const { launch, openPrinter } = require("./helpers");

let launched;

test.afterEach(async () => {
  await launched.app.close();
});

const contentWidth = (page) => page.evaluate(() => document.documentElement.clientWidth);

test("uses the full window width for content", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { app, page } = launched;
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setSize(1440, 900);
  });
  await expect.poll(() => contentWidth(page)).toBeGreaterThan(1400);
  const width = await contentWidth(page);

  const home = page.locator("#page-home");
  await expect(home).toBeVisible();
  expect(Math.abs((await home.boundingBox()).width - width)).toBeLessThanOrEqual(1);

  await openPrinter(page);
  const device = page.locator("#page-device");
  expect(Math.abs((await device.boundingBox()).width - width)).toBeLessThanOrEqual(1);
  const list = await page.locator(".finding-list").first().boundingBox();
  const rows = page.locator('.checks-list > .finding:not([data-severity="ok"])');
  const count = await rows.count();
  expect(count).toBeGreaterThan(0);
  for (let index = 0; index < count; index += 1) {
    const row = await rows.nth(index).boundingBox();
    expect(Math.abs(row.width - list.width)).toBeLessThanOrEqual(1);
  }
  // The findings container spans the page, minus its padding and the card's.
  expect(list.width).toBeGreaterThan(width - 120);

  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.locator("#page-settings")).toBeVisible();
  expect(Math.abs((await page.locator("#page-settings").boundingBox()).width - width)).toBeLessThanOrEqual(1);
});

test("the empty top bar between the tabs and the right-side buttons drags the window", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { app, page } = launched;
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setSize(1440, 900);
  });
  await expect.poll(() => contentWidth(page)).toBeGreaterThan(1400);
  await expect(page.locator(".tabs .tab:not([hidden])")).toHaveCount(3);
  const regions = await page.evaluate(() => {
    const region = (node) => getComputedStyle(node).getPropertyValue("-webkit-app-region").trim();
    /** The app region that applies at a node: its own, or the nearest ancestor's that is set. */
    const effective = (node) => {
      for (let current = node; current instanceof Element; current = current.parentElement) {
        const value = region(current);
        if (value && value !== "none") {
          return value;
        }
      }
      return "none";
    };
    const tabs = [...document.querySelectorAll(".tabs .tab:not([hidden])")];
    const lastTabRight = Math.max(...tabs.map((tab) => tab.getBoundingClientRect().right));
    const controlsLeft = document.querySelector(".topbar-nav").getBoundingClientRect().left;
    const bar = document.querySelector(".topbar").getBoundingClientRect();
    const gap = document.elementFromPoint((lastTabRight + controlsLeft) / 2, bar.top + bar.height / 2);
    return {
      gapWidth: controlsLeft - lastTabRight,
      gap: effective(gap),
      tabs: tabs.map(region),
      more: region(document.querySelector(".tabs-more")),
      menu: region(document.querySelector(".tabs-menu")),
      controls: region(document.querySelector(".topbar-nav")),
    };
  });
  expect(regions.gapWidth).toBeGreaterThan(100);
  expect(regions.gap).toBe("drag");
  expect(new Set(regions.tabs)).toEqual(new Set(["no-drag"]));
  expect(regions.more).toBe("no-drag");
  expect(regions.menu).toBe("no-drag");
  expect(regions.controls).toBe("no-drag");
});

test("every button has the same height and text size on every page", async () => {
  launched = await launch({ fixtures: "queue-stopped" });
  const { app, page } = launched;
  const sizes = () =>
    page.locator(".button:visible").evaluateAll((nodes) =>
      nodes.map((node) => {
        const label = node.querySelector(".button-label") ?? node;
        return `${node.getBoundingClientRect().height}px / ${getComputedStyle(label).fontSize}`;
      }),
    );
  const seen = [];
  // Overview: Refresh devices.
  await expect(page.locator("#devices .device-row").first()).toBeVisible();
  seen.push(...(await sizes()));
  // Printer: Print test page and the Copy buttons next to commands.
  await page.locator(".tabs .tab").nth(1).click();
  await expect(page.locator(".printer .command .button").first()).toBeVisible();
  seen.push(...(await sizes()));
  // Scanner: both scan buttons, then Show in Finder under them.
  await app.evaluate(({ dialog }) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: "/tmp/made-up/Scan.pdf" });
  });
  await page.locator(".tabs .tab").nth(2).click();
  const scan = page.locator(".scan-button").first();
  if (await scan.isEnabled()) {
    await scan.click();
    await expect(page.locator(".scan-reveal")).toBeVisible();
  }
  seen.push(...(await sizes()));
  // Settings: languages, Show in Finder, Uninstall.
  await page.locator(".topbar-link").click();
  await expect(page.locator("#uninstall")).toBeVisible();
  await expect(page.locator("#locations .button").first()).toBeVisible();
  seen.push(...(await sizes()));
  expect(seen.length).toBeGreaterThanOrEqual(8);
  expect(new Set(seen)).toEqual(new Set(["28px / 13px"]));
});
