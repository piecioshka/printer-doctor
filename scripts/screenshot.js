// Regenerates docs/screenshots/home.png (Overview), device.png (the Brother tab) and scanner.png (the Canon tab)
// from the "demo" fixtures (made-up devices).
const { mkdirSync, mkdtempSync, writeFileSync } = require("node:fs");
const path = require("node:path");
const { _electron: electron } = require("@playwright/test");

const ROOT = path.join(__dirname, "..");
const OUT_DIR = path.join(ROOT, "docs", "screenshots");

function cleanEnv(dataDir) {
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== "ELECTRON_RUN_AS_NODE") {
      env[key] = value;
    }
  }
  return {
    ...env,
    APP_HEADLESS: "1",
    APP_DATA_DIR: dataDir,
    PRINTER_DOCTOR_FIXTURES: path.join(ROOT, "test", "fixtures", "demo"),
  };
}

async function shoot(app, page, name) {
  await page.waitForTimeout(500);
  const png = await app.evaluate(async ({ BrowserWindow }) => {
    const image = await BrowserWindow.getAllWindows()[0].webContents.capturePage();
    return image.toPNG().toString("base64");
  });
  mkdirSync(OUT_DIR, { recursive: true });
  const out = path.join(OUT_DIR, name);
  writeFileSync(out, Buffer.from(png, "base64"));
  console.log(`Saved ${path.relative(ROOT, out)}`);
}

async function main() {
  const tmpRoot = path.join(ROOT, "tmp", "screenshots");
  mkdirSync(tmpRoot, { recursive: true });
  const dataDir = path.join(mkdtempSync(path.join(tmpRoot, "run-")), "user-data");
  // A hidden window has no display to take the Retina scale from, so it is forced to 2x.
  const args = [".", "--force-device-scale-factor=2", ...(process.platform === "linux" ? ["--no-sandbox"] : [])];
  const app = await electron.launch({ args, cwd: ROOT, env: cleanEnv(dataDir) });
  try {
    const page = await app.firstWindow();
    await page.waitForLoadState("domcontentloaded");
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1200, 480));
    // A window off screen gets classic scrollbars; a screenshot is what the app looks like with overlay ones.
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.insertCSS("::-webkit-scrollbar { display: none; }"),
    );
    await page.waitForSelector("text=/toner/i");
    await shoot(app, page, "home.png");
    await page
      .locator('a.tab[href^="#/device/"]', { hasText: /brother/i })
      .first()
      .click();
    await page.waitForFunction(() => location.hash.startsWith("#/device/"));
    await shoot(app, page, "device.png");
    await page.locator('a.tab[href^="#/device/"]', { hasText: /canon/i }).first().click();
    await page.locator("#page-device .scanner").waitFor();
    await shoot(app, page, "scanner.png");
  } finally {
    await app.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
