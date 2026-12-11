const { mkdirSync, mkdtempSync } = require("node:fs");
const path = require("node:path");
const { _electron: electron } = require("@playwright/test");

const TMP_ROOT = path.join(__dirname, "..", "tmp", "e2e");

/** The environment for the app: headless, without ELECTRON_RUN_AS_NODE. */
function cleanEnv(dataDir, fixtures, extra) {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== "ELECTRON_RUN_AS_NODE") {
      env[key] = value;
    }
  }
  const result = { ...env, ...extra, APP_HEADLESS: "1", APP_DATA_DIR: dataDir };
  if (fixtures) {
    result.PRINTER_DOCTOR_FIXTURES = path.join(__dirname, "..", "test", "fixtures", fixtures);
  }
  return result;
}

/**
 * Launches the app from source with an isolated data folder in `tmp/`. Pass the `dataDir` of an
 * earlier launch to restart the app with its stored data, `env` for extra environment variables.
 */
async function launch({ fixtures, dataDir: reuse, env: extra = {} } = {}) {
  mkdirSync(TMP_ROOT, { recursive: true });
  const dataDir = reuse ?? path.join(mkdtempSync(path.join(TMP_ROOT, "run-")), "user-data");
  // Linux CI runners cannot use Chromium's sandbox; macOS keeps it.
  const args = process.platform === "linux" ? [".", "--no-sandbox"] : ["."];
  const app = await electron.launch({ args, env: cleanEnv(dataDir, fixtures, extra) });
  const page = await app.firstWindow();
  await page.waitForLoadState("domcontentloaded");
  return { app, page, dataDir };
}

/** Opens the tab of the first printer (right after Overview) and waits for its page. */
async function openPrinter(page) {
  await page.locator(".tabs .tab").nth(1).click();
  await page.locator("#page-device .printer").waitFor();
}

/** Picks a language in Settings > Language (the only place it can be changed), then returns to the page shown before. */
async function switchLanguage(page, lang) {
  const hash = await page.evaluate(() => location.hash);
  await page.locator(".topbar-link").click();
  await page.locator(`.settings-language [data-lang="${lang}"]`).click();
  await page.waitForFunction((expected) => document.documentElement.lang === expected, lang);
  await page.evaluate((target) => {
    location.hash = target || "#/";
  }, hash);
}

module.exports = { launch, openPrinter, switchLanguage };
