const { test, expect } = require("@playwright/test");
const { launch } = require("./helpers");

let launched;

test.afterEach(async () => {
  await launched.app.close();
});

const visibleTabs = (page) => page.locator(".tabs .tab:not([hidden])");

async function resize(app, page, width) {
  await app.evaluate(({ BrowserWindow }, w) => {
    BrowserWindow.getAllWindows()[0].setSize(w, 800);
  }, width);
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBeLessThanOrEqual(width);
}

test("shows Overview without a dot, then one tab per device with a status dot", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { page } = launched;
  const tabs = visibleTabs(page);
  await expect(tabs).toHaveCount(3);
  await expect(tabs.locator(".tab-label")).toHaveText(["Overview", "Brother HL-1210W series", "Canon LiDE 400"]);
  await expect(tabs.nth(0).locator(".tab-dot")).toHaveCount(0);
  await expect(tabs.nth(1).locator(".tab-dot")).toHaveClass(/tab-dot-error/);
  // The scanner of this scenario is not on USB.
  await expect(tabs.nth(2).locator(".tab-dot")).toHaveClass(/tab-dot-error/);
  await expect(tabs.nth(0)).toHaveAttribute("aria-selected", "true");
  // Tabs cannot be closed.
  await expect(page.locator(".tabs button:not(.tabs-more)")).toHaveCount(0);
  await expect(page.locator(".tab-close")).toHaveCount(0);
  // The Overview lists every device.
  await expect(page.locator("#page-home .device-row")).toHaveCount(2);
});

test("shows the full device names when the top bar has room", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { app, page } = launched;
  await resize(app, page, 1200);
  const labels = visibleTabs(page).locator(".tab-label");
  await expect(labels).toHaveCount(3);
  const truncated = await labels.evaluateAll((nodes) =>
    nodes.filter((node) => node.scrollWidth > node.clientWidth).map((node) => node.textContent),
  );
  expect(truncated).toEqual([]);
});

test("opens the page of a printer and of a scanner", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { page } = launched;
  await visibleTabs(page).nth(1).click();
  await expect(page.locator("#page-device .printer")).toBeVisible();
  await expect(page.locator("#page-device .finding").first()).toBeVisible();
  await expect(page.locator("#page-home")).toBeHidden();
  await expect(visibleTabs(page).nth(1)).toHaveAttribute("aria-selected", "true");
  expect(await page.evaluate(() => location.hash)).toMatch(/^#\/device\/.+/);
  await visibleTabs(page).nth(2).click();
  await expect(page.locator("#page-device .scanner .finding-title")).toHaveText([
    "The scanner is not connected over USB",
  ]);
  await expect(page.locator("#page-device .printer")).toHaveCount(0);
  await expect(page.locator("#page-device .scanner")).toContainText("Canon_LiDE_400");
});

test("an unknown device route falls back to the Overview", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { page } = launched;
  await page.evaluate(() => {
    location.hash = "#/device/nope";
  });
  await expect(page.locator("#page-home")).toBeVisible();
  await expect(page.locator("#page-device")).toBeHidden();
  await expect(visibleTabs(page).first()).toHaveAttribute("aria-selected", "true");
});

test("falls back to the Overview when the active device disappears", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { app, page } = launched;
  await visibleTabs(page).nth(1).click();
  await expect(page.locator("#page-device .printer")).toBeVisible();
  const result = await page.evaluate(() => window.app.diagnose());
  const rest = { ...result, devices: result.devices.filter((device) => device.kind !== "printer") };
  await app.evaluate(({ ipcMain }, next) => {
    ipcMain.removeHandler("diagnosis:run");
    ipcMain.handle("diagnosis:run", () => next);
  }, rest);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator("#page-home")).toBeVisible();
  await expect(page.locator("#page-device")).toBeHidden();
  await expect(visibleTabs(page).locator(".tab-label")).toHaveText(["Overview", "Canon LiDE 400"]);
  await expect(page.locator("#page-home .device-row")).toHaveCount(1);
});

test("puts the tabs that do not fit behind a » button", async () => {
  launched = await launch({ fixtures: "many-devices" });
  const { app, page } = launched;
  await resize(app, page, 960);
  const more = page.locator(".tabs-more");
  await expect(more).toBeVisible();
  await expect(more).toHaveText("»");
  await expect(more).toHaveAttribute("aria-haspopup", "menu");
  await expect(more).toHaveAttribute("aria-expanded", "false");
  const fits = await page.locator(".tabs-strip").evaluate((node) => node.scrollWidth <= node.clientWidth);
  expect(fits).toBe(true);
  const shown = await visibleTabs(page).count();
  expect(shown).toBeGreaterThan(1);
  expect(shown).toBeLessThan(16);
  const widths = await visibleTabs(page).evaluateAll((nodes) => nodes.map((node) => node.offsetWidth));
  for (const width of widths) {
    expect(width).toBeGreaterThanOrEqual(120);
  }

  await more.click();
  await expect(more).toHaveAttribute("aria-expanded", "true");
  const items = page.locator(".tabs-menu [role=menuitem]");
  await expect(items).toHaveCount(16 - shown);
  const hidden = await items.allTextContents();
  const shownLabels = await visibleTabs(page).locator(".tab-label").allTextContents();
  expect(new Set([...hidden, ...shownLabels]).size).toBe(16);

  const target = hidden[hidden.length - 1];
  await items.last().click();
  await expect(page.locator(".tabs-menu")).toBeHidden();
  const active = page.locator(".tabs .tab[aria-selected=true]");
  await expect(active).toBeVisible();
  await expect(active.locator(".tab-label")).toHaveText(target);
  await expect(page.locator("#page-device .printer")).toBeVisible();
  const stillFits = await page.locator(".tabs-strip").evaluate((node) => node.scrollWidth <= node.clientWidth);
  expect(stillFits).toBe(true);
  await more.click();
  await expect(items).toHaveCount(16 - shown);
  await expect(page.locator(".tabs-menu")).not.toContainText(target);
});

test("shows every tab and no » button when the window is wide enough", async () => {
  launched = await launch({ fixtures: "many-devices" });
  const { app, page } = launched;
  await resize(app, page, 960);
  await expect(page.locator(".tabs-more")).toBeVisible();
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setSize(3600, 800);
  });
  await expect(page.locator(".tabs-more")).toBeHidden();
  await expect(visibleTabs(page)).toHaveCount(16);
});

test("shows a printer or scanner icon next to every device name", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { page } = launched;
  const tabs = visibleTabs(page);
  await expect(tabs.nth(1).locator("svg.device-icon.device-icon-printer")).toBeVisible();
  await expect(tabs.nth(2).locator("svg.device-icon.device-icon-scanner")).toBeVisible();
  await expect(tabs.nth(0).locator(".device-icon")).toHaveCount(0);
  const rows = page.locator(".device-row");
  await expect(rows.nth(0).locator("svg.device-icon-printer")).toBeVisible();
  await expect(rows.nth(1).locator("svg.device-icon-scanner")).toBeVisible();
  await tabs.nth(1).click();
  await expect(page.locator("#page-device .printer-head svg.device-icon-printer")).toBeVisible();
  await tabs.nth(2).click();
  await expect(page.locator("#page-device .printer-head svg.device-icon-scanner")).toBeVisible();
  for (const svg of await page.locator(".device-icon").all()) {
    await expect(svg).toHaveAttribute("aria-hidden", "true");
    await expect(svg).toHaveAttribute("stroke", "currentColor");
    await expect(svg).toHaveAttribute("fill", "none");
    await expect(svg).toHaveAttribute("stroke-width", "2");
  }
});

test("device icons are centered in the tab and keep the ellipsis", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { app, page } = launched;
  await resize(app, page, 1000);
  const info = await page.evaluate(() => {
    const bar = document.querySelector(".topbar").getBoundingClientRect();
    const middle = bar.top + bar.height / 2;
    return [...document.querySelectorAll(".tabs .tab:not([hidden]) .device-icon")].map((icon) => {
      const box = icon.getBoundingClientRect();
      const tab = icon.closest(".tab").getBoundingClientRect();
      return { offset: Math.abs(box.top + box.height / 2 - middle), inside: box.right <= tab.right && box.width >= 14 };
    });
  });
  expect(info.length).toBe(2);
  for (const item of info) {
    expect(item.offset).toBeLessThanOrEqual(1);
    expect(item.inside).toBe(true);
  }
  const label = await page
    .locator(".tabs .tab-label")
    .nth(1)
    .evaluate((node) => getComputedStyle(node).textOverflow);
  expect(label).toBe("ellipsis");
});
