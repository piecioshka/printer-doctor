const { readFileSync } = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test, expect } = require("@playwright/test");
const { launch } = require("./helpers");

const pkg = JSON.parse(readFileSync(path.join(__dirname, "..", "package.json"), "utf8"));
// The version is always shown with the `v` prefix, e.g. `v1.0.0`.
const version = `v${pkg.version}`;

let launched;

test.beforeEach(async () => {
  launched = await launch();
});

test.afterEach(async () => {
  await launched.app.close();
});

test("starts headless with the home view", async () => {
  const { app, page } = launched;
  const visible = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible());
  expect(visible).toBe(false);
  await expect(page.locator("h1")).toHaveCount(1);
  await expect(page.locator("#page-home")).toBeVisible();
});

test("uses the isolated data folder", async () => {
  const { app, dataDir } = launched;
  const userData = await app.evaluate(({ app: electronApp }) => electronApp.getPath("userData"));
  expect(userData).toBe(dataDir);
});

test("topbar is 40 px high, shows the version and stays the same on every page", async () => {
  const { page } = launched;
  const topbar = page.locator(".topbar");
  expect(version).toMatch(/^v\d+\.\d+\.\d+/);
  await expect(page.locator(".topbar-logo + .topbar-version")).toHaveText(/^v\d+\.\d+\.\d+/);
  await expect(page.locator(".topbar-version")).toHaveText(version);
  const home = await topbar.boundingBox();
  expect(home?.height).toBe(40);
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.locator("#page-settings")).toBeVisible();
  expect(await topbar.boundingBox()).toEqual(home);
  await expect(page.locator(".topbar-version")).toHaveText(version);
});

test("settings is its own route and ends with Data, Uninstall and About", async () => {
  const { page } = launched;
  await page.evaluate(() => {
    location.hash = "#/settings";
  });
  await page.reload();
  await expect(page.locator("#page-settings")).toBeVisible();
  await expect(page.locator("#page-home")).toBeHidden();
  const headings = await page.locator("#page-settings .settings-heading").allTextContents();
  expect(headings.slice(-3)).toEqual(["Data", "Uninstall", "About"]);
});

test("Data lists the isolated data folder with Show in Finder", async () => {
  const { page, dataDir } = launched;
  await page.getByRole("link", { name: "Settings" }).click();
  const home = os.homedir();
  const display = dataDir.startsWith(`${home}/`) ? `~${dataDir.slice(home.length)}` : dataDir;
  const row = page.locator(".location", { hasText: display });
  await expect(row).toHaveCount(1);
  await expect(row.getByRole("button", { name: "Show in Finder" })).toBeVisible();
  // Development run: no app bundle and no system locations of the real install.
  await expect(page.locator(".location")).toHaveCount(1);
});

test("refuses to reveal a path outside its own list", async () => {
  const { page } = launched;
  const error = await page.evaluate(() =>
    window.app.revealLocation("/etc").then(
      () => null,
      (e) => String(e),
    ),
  );
  expect(error).toContain("unknown location");
});

test("Uninstall is disabled and refused in a development run", async () => {
  const { page } = launched;
  await page.getByRole("link", { name: "Settings" }).click();
  const button = page.getByRole("button", { name: "Uninstall…" });
  await expect(button).toBeDisabled();
  await expect(page.locator("#uninstall-note")).toBeVisible();
  const error = await page.evaluate(() =>
    window.app.uninstall().then(
      () => null,
      (e) => String(e),
    ),
  );
  expect(error).toContain("Only the packaged app");
});

test("About shows the version and the build", async () => {
  const { page } = launched;
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.locator("#about-version")).toHaveText(version);
  await expect(page.locator("#about-version")).toHaveText(/^v\d+\.\d+\.\d+/);
  await expect(page.locator("#about-build")).toHaveText(/^[0-9a-f]{7,} \(\d{4}-\d{2}-\d{2} \d{2}:\d{2}\)$/);
});

test("Tab does not move focus between controls", async () => {
  const { page } = launched;
  await page.getByRole("link", { name: "Settings" }).click();
  await page.locator("body").click({ position: { x: 300, y: 300 } });
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("BODY");
});

test("version sits right after the app name, on the left of the top bar", async () => {
  const { page } = launched;
  const bar = await page.locator(".topbar").boundingBox();
  const name = await page.locator(".topbar-logo").boundingBox();
  const shown = await page.locator(".topbar-version").boundingBox();
  const gap = shown.x - (name.x + name.width);
  expect(gap).toBeGreaterThanOrEqual(4);
  expect(gap).toBeLessThanOrEqual(12);
  expect(shown.x + shown.width).toBeLessThan(bar.x + bar.width / 2);
});

test("centers everything in the top bar vertically", async () => {
  const { page } = launched;
  for (const route of ["home", "settings"]) {
    await page.evaluate((hash) => {
      location.hash = hash;
    }, `#/${route}`);
    await expect(page.locator(`#page-${route}`)).toBeVisible();
    const offsets = await page.evaluate(() => {
      const bar = document.querySelector(".topbar").getBoundingClientRect();
      const middle = bar.top + bar.height / 2;
      const selector =
        ".topbar-logo, .topbar-icon, .topbar-version, .topbar-nav > *, .tabs .tab:not([hidden]), .tabs-more";
      return [...document.querySelectorAll(selector)]
        .map((element) => ({ element, box: element.getBoundingClientRect() }))
        .filter(({ box }) => box.width > 0 && box.height > 0)
        .map(({ element, box }) => ({
          name: element.id || element.className || element.tagName,
          offset: Math.abs(box.top + box.height / 2 - middle),
        }));
    });
    expect(offsets.length).toBeGreaterThanOrEqual(5);
    for (const { name, offset } of offsets) {
      expect(offset, `${name} is off the middle of the top bar on ${route}`).toBeLessThanOrEqual(1);
    }
  }
});

test("the flag glyph sits in the middle of the top bar, not just its box", async () => {
  const { app, page } = launched;
  // The emoji draws high inside its line box, so measure the painted pixels, not the box.
  const rect = await page.evaluate(() => {
    const box = document.querySelector(".language-toggle").getBoundingClientRect();
    // Stop above the top bar's bottom border, which would count as ink.
    return { x: Math.floor(box.x), y: 0, width: Math.ceil(box.width), height: 38 };
  });
  const ink = await app.evaluate(async ({ BrowserWindow }, area) => {
    const image = await BrowserWindow.getAllWindows()[0].webContents.capturePage(area);
    const { width, height } = image.getSize();
    const pixels = image.toBitmap();
    const distance = (index) =>
      Math.abs(pixels[index] - pixels[0]) +
      Math.abs(pixels[index + 1] - pixels[1]) +
      Math.abs(pixels[index + 2] - pixels[2]);
    const rows = [];
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (distance((y * width + x) * 4) > 60) {
          rows.push(y);
          break;
        }
      }
    }
    const scale = height / area.height;
    return { top: rows[0] / scale, bottom: rows[rows.length - 1] / scale };
  }, rect);
  const middle = await page.evaluate(() => {
    const bar = document.querySelector(".topbar").getBoundingClientRect();
    return bar.top + bar.height / 2;
  });
  expect(Math.abs((ink.top + ink.bottom) / 2 - middle)).toBeLessThanOrEqual(1);
});

test("shows the app icon right before the name, inside the h1", async () => {
  const { page } = launched;
  const icon = page.locator(".topbar-logo > :first-child");
  await expect(icon).toHaveClass(/topbar-icon/);
  await expect(icon).toHaveAttribute("alt", "");
  await expect(icon).toBeVisible();
  expect(await icon.evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);
  const box = await icon.boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(18);
  expect(box.width).toBeLessThanOrEqual(22);
  await expect(page.locator(".topbar-logo")).toHaveText("Printer Doctor");
});
