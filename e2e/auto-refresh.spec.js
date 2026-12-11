const { test, expect } = require("@playwright/test");
const { launch } = require("./helpers");

let launched;

test.afterEach(async () => {
  await launched.app.close();
});

test("notices an unplugged scanner on its own, without a click and without touching the Refresh button", async () => {
  launched = await launch({ fixtures: "ready" });
  const { app, page } = launched;
  const tag = page.locator("#devices .device-row").nth(1).locator(".device-row-summary");
  await expect(tag).toHaveText("Ready to scan");
  await page.evaluate(() => {
    window.refreshLabels = [];
    const button = document.getElementById("refresh");
    new MutationObserver(() => window.refreshLabels.push(button.textContent)).observe(button, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  });
  // From now on the system "says" the scanner is gone.
  const result = await page.evaluate(() => window.app.diagnose("en"));
  result.devices[1].usbConnected = false;
  result.devices[1].verdict = { severity: "error", text: "The scanner is not connected over USB" };
  await app.evaluate(({ ipcMain }, answer) => {
    ipcMain.removeHandler("diagnosis:run");
    ipcMain.handle("diagnosis:run", () => ({ ...answer, checkedAt: new Date().toISOString() }));
  }, result);
  await expect(tag).toHaveText("The scanner is not connected over USB", { timeout: 12_000 });
  await expect(page.locator(".tabs .tab").nth(2).locator(".tab-dot")).toHaveClass(/tab-dot-error/);
  expect(await page.evaluate(() => window.refreshLabels)).not.toContain("Refreshing devices…");
});

test("leaves the page alone when an automatic check finds nothing new", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { page } = launched;
  const row = page.locator("#devices .device-row").first();
  await expect(row).toBeVisible();
  await row.evaluate((node) => {
    node.dataset.mark = "kept";
  });
  const checkedAt = () => page.locator("#checked").getAttribute("data-checked-at");
  const before = await checkedAt();
  await expect.poll(checkedAt, { timeout: 12_000 }).not.toBe(before);
  // The same nodes are still there: nothing was rebuilt.
  await expect(row).toHaveAttribute("data-mark", "kept");
});

test("does not check on its own while the window is hidden", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { page } = launched;
  const checkedAt = () => page.locator("#checked").getAttribute("data-checked-at");
  await expect(page.locator("#devices .device-row").first()).toBeVisible();
  // A headless window counts as visible, so say it is hidden, as a window closed to the menu bar is.
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { get: () => true });
  });
  const before = await checkedAt();
  await page.waitForTimeout(6000);
  expect(await checkedAt()).toBe(before);
});

test("shows the hand over what can be clicked and spins the refresh pictogram while busy", async () => {
  launched = await launch({ fixtures: "ready" });
  const { page } = launched;
  const cursor = (selector) =>
    page
      .locator(selector)
      .first()
      .evaluate((node) => getComputedStyle(node).cursor);
  await expect(page.locator("#devices .device-row").first()).toBeVisible();
  await expect(page.locator("#refresh svg.button-icon")).toHaveCount(1);
  for (const selector of ["#refresh", ".tabs .tab", ".topbar-link", ".device-row"]) {
    expect(await cursor(selector), selector).toBe("pointer");
  }
  await page.locator(".tabs .tab").nth(1).click();
  for (const selector of [".test-page-button", ".checks-summary", ".queue-summary"]) {
    expect(await cursor(selector), selector).toBe("pointer");
  }
  expect(await cursor(".printer-head .badge")).not.toBe("pointer");
  await page.locator(".topbar-link").click();
  expect(await cursor(".language-option")).toBe("pointer");
  // Disabled in a development run: no hand.
  expect(await cursor("#uninstall")).not.toBe("pointer");
  expect(await cursor("#launch-at-login")).not.toBe("pointer");
  const spinning = await page.evaluate(() => {
    const button = document.getElementById("refresh");
    button.setAttribute("aria-busy", "true");
    const name = getComputedStyle(button.querySelector("svg")).animationName;
    button.removeAttribute("aria-busy");
    return [name, getComputedStyle(button.querySelector("svg")).animationName];
  });
  expect(spinning).toEqual(["spin", "none"]);
});
