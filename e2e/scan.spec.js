const { test, expect } = require("@playwright/test");
const { launch, switchLanguage } = require("./helpers");

let launched;

test.afterEach(async () => {
  await launched.app.close();
});

/** Replaces the save dialog: answers with `filePath` (`null` cancels) after `delay` ms. Keeps the calls. */
async function stubSaveDialog(app, filePath, delay = 0) {
  await app.evaluate(
    ({ dialog }, [target, wait]) => {
      globalThis.saveDialogCalls = [];
      dialog.showSaveDialog = async (...args) => {
        globalThis.saveDialogCalls.push(args[args.length - 1]);
        await new Promise((resolve) => setTimeout(resolve, wait));
        return target === null ? { canceled: true } : { canceled: false, filePath: target };
      };
    },
    [filePath, delay],
  );
}

async function openScanner(page) {
  await page.locator(".tabs .tab").nth(2).click();
  await page.locator("#page-device .scanner").waitFor();
}

test("shows both scan buttons on the scanner header only", async () => {
  launched = await launch({ fixtures: "ready" });
  const { page } = launched;
  await openScanner(page);
  const buttons = page.locator(".scanner .printer-head .scan-button");
  await expect(buttons).toHaveText(["Scan document", "Scan photo"]);
  await expect(buttons.first()).toHaveAttribute("data-device", "Canon_LiDE_400");
  await expect(buttons.first()).toBeEnabled();
  // Each button starts with its own pictogram: a page for the document, a picture for the photo.
  await expect(buttons.first().locator("svg.button-icon path")).toHaveCount(5);
  await expect(buttons.nth(1).locator("svg.button-icon circle")).toHaveCount(1);
  await page.locator(".tabs .tab").nth(1).click();
  await page.locator("#page-device .printer").waitFor();
  await expect(page.locator(".scan-button")).toHaveCount(0);
});

test("shows a connected scanner as ready, with a green dot on its tab", async () => {
  launched = await launch({ fixtures: "ready" });
  const { page } = launched;
  await expect(page.locator("#devices .device-row").nth(1).locator(".device-row-summary")).toHaveText("Ready to scan");
  await expect(page.locator("#devices .device-row").nth(1).locator(".tab-dot")).toHaveClass(/tab-dot-ok/);
  await openScanner(page);
  await expect(page.locator(".tabs .tab").nth(2).locator(".tab-dot")).toHaveClass(/tab-dot-ok/);
  // The serial number sits next to the name, as on a printer tab.
  await expect(page.locator(".scanner .printer-head .device-serial")).toHaveText("A0B000");
  await expect(page.locator(".scanner .printer-head .badge")).toHaveText("Ready to scan");
  await expect(page.locator(".scanner .printer-head .badge")).toHaveAttribute("data-severity", "ok");
  await expect(page.locator(".scanner .verdict")).toHaveCount(0);
});

test("blocks both buttons and says why when the scanner is not on USB", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { page } = launched;
  await openScanner(page);
  const buttons = page.locator(".scan-button");
  await expect(buttons).toHaveCount(2);
  await expect(buttons.first()).toBeDisabled();
  await expect(buttons.nth(1)).toBeDisabled();
  await expect(buttons.first()).toHaveAttribute("title", "The scanner is not seen on USB; connect it first.");
  const banner = page.locator(".scanner .verdict");
  await expect(banner).toHaveAttribute("data-severity", "error");
  await expect(banner.locator(".verdict-text")).toHaveText("The scanner is not connected over USB");
  await expect(banner.locator(".verdict-recommendation")).toHaveText(
    "Check the cable and that the scanner is switched on",
  );
  await expect(page.locator(".tabs .tab").nth(2).locator(".tab-dot")).toHaveClass(/tab-dot-error/);
});

test("scans a document into the chosen PDF and offers to show it in Finder", async () => {
  launched = await launch({ fixtures: "ready" });
  const { app, page } = launched;
  await openScanner(page);
  await stubSaveDialog(app, "/tmp/made-up/Scan");
  await app.evaluate(({ shell }) => {
    globalThis.revealed = [];
    shell.showItemInFolder = (target) => globalThis.revealed.push(target);
  });
  await page.locator(".scan-button", { hasText: "Scan document" }).click();
  // The format decides the extension, whatever the user typed.
  await expect(page.locator(".scan-note")).toContainText("Saved to /tmp/made-up/Scan.pdf");
  await expect(page.locator(".scan-button").first()).toHaveText("Scan document");
  await expect(page.locator(".scan-button").first()).toBeEnabled();
  const calls = await app.evaluate(() => globalThis.saveDialogCalls);
  expect(calls).toHaveLength(1);
  expect(calls[0].defaultPath).toMatch(/Scan \d{4}-\d{2}-\d{2} \d{2}\.\d{2}\.\d{2}\.pdf$/);
  expect(calls[0].filters).toEqual([{ name: "PDF", extensions: ["pdf"] }]);
  await page.locator(".scan-reveal").click();
  await expect.poll(() => app.evaluate(() => globalThis.revealed)).toEqual(["/tmp/made-up/Scan.pdf"]);
});

test("scans a photo as a JPEG", async () => {
  launched = await launch({ fixtures: "ready" });
  const { app, page } = launched;
  await openScanner(page);
  await stubSaveDialog(app, "/tmp/made-up/Photo.jpg");
  await page.locator(".scan-button", { hasText: "Scan photo" }).click();
  await expect(page.locator(".scan-note")).toContainText("Saved to /tmp/made-up/Photo.jpg");
  const calls = await app.evaluate(() => globalThis.saveDialogCalls);
  expect(calls[0].defaultPath).toMatch(/\.jpg$/);
});

test("shows the working label and blocks both buttons while scanning", async () => {
  launched = await launch({ fixtures: "ready" });
  const { app, page } = launched;
  await openScanner(page);
  await stubSaveDialog(app, "/tmp/made-up/Scan.pdf", 800);
  const buttons = page.locator(".scan-button");
  await buttons.first().click();
  await expect(buttons.first()).toHaveText("Scanning document…");
  await expect(buttons.first()).toHaveAttribute("aria-busy", "true");
  await expect(buttons.first()).toBeDisabled();
  await expect(buttons.nth(1)).toHaveText("Scan photo");
  await expect(buttons.nth(1)).toBeDisabled();
  await expect(page.locator(".scan-note")).toBeVisible();
  await expect(buttons.nth(1)).toBeEnabled();
});

test("leaves no note when the save dialog is canceled", async () => {
  launched = await launch({ fixtures: "ready" });
  const { app, page } = launched;
  await openScanner(page);
  await stubSaveDialog(app, null);
  await page.locator(".scan-button").first().click();
  await expect.poll(() => app.evaluate(() => globalThis.saveDialogCalls.length)).toBe(1);
  await expect(page.locator(".scan-button").first()).toBeEnabled();
  await expect(page.locator(".scan-note")).toHaveCount(0);
});

test("refuses to show a file in Finder that was not scanned in this session", async () => {
  launched = await launch({ fixtures: "ready" });
  const { page } = launched;
  await openScanner(page);
  const error = await page.evaluate(() => window.app.revealScan("/etc/hosts").catch((reason) => reason.message));
  expect(error).toContain("unknown scan");
});

test("words the buttons and the note in Polish", async () => {
  launched = await launch({ fixtures: "ready" });
  const { app, page } = launched;
  await switchLanguage(page, "pl");
  await openScanner(page);
  await expect(page.locator(".scan-button")).toHaveText(["Skanuj dokument", "Skanuj zdjęcie"]);
  await stubSaveDialog(app, "/tmp/made-up/Skan.pdf");
  await page.locator(".scan-button").first().click();
  await expect(page.locator(".scan-note")).toContainText("Zapisano w /tmp/made-up/Skan.pdf");
  await expect(page.locator(".scan-reveal")).toHaveText("Pokaż w Finderze");
  const calls = await app.evaluate(() => globalThis.saveDialogCalls);
  expect(calls[0].defaultPath).toMatch(/Skan \d{4}-/);
});

test("darkens every kind of button on hover, but not a disabled one", async () => {
  launched = await launch({ fixtures: "ready" });
  const { app, page } = launched;
  // This scenario reports "just now" on every check, which redraws the page; a redraw under the
  // pointer would move the control being hovered, so the diagnosis is frozen first.
  const frozen = await page.evaluate(() => window.app.diagnose("en"));
  await app.evaluate(({ ipcMain }, answer) => {
    ipcMain.removeHandler("diagnosis:run");
    ipcMain.handle("diagnosis:run", () => answer);
  }, frozen);
  const background = (locator) => locator.evaluate((node) => getComputedStyle(node).backgroundColor);
  const darkensOnHover = async (control) => {
    const idle = await background(control);
    await control.hover();
    await expect.poll(() => background(control)).not.toBe(idle);
  };
  await openScanner(page);
  await darkensOnHover(page.locator(".scan-button").first());
  await darkensOnHover(page.locator(".tabs .tab").nth(1));
  await darkensOnHover(page.locator(".topbar-link"));
  await page.locator(".tabs .tab").nth(1).click();
  await darkensOnHover(page.locator(".test-page-button"));
  await page.locator(".tabs .tab").first().click();
  await expect(page.locator("#refresh")).toBeEnabled();
  await darkensOnHover(page.locator("#refresh"));
  await page.locator(".topbar-link").click();
  await darkensOnHover(page.locator(".language-option").first());
  const uninstall = page.locator("#uninstall");
  await expect(uninstall).toBeVisible();
  await expect(uninstall).toBeDisabled();
  const idle = await background(uninstall);
  await uninstall.hover({ force: true });
  expect(await background(uninstall)).toBe(idle);
});

test("draws buttons as filled boxes with a border and status labels as flat pills without one", async () => {
  launched = await launch({ fixtures: "ready" });
  const { page } = launched;
  await page.locator(".tabs .tab").nth(1).click();
  const look = (locator) =>
    locator.evaluate((node) => {
      const style = getComputedStyle(node);
      return { border: style.borderTopWidth, shadow: style.boxShadow, radius: style.borderTopLeftRadius };
    });
  const button = await look(page.locator(".printer-head .test-page-button"));
  const label = await look(page.locator(".printer-head .badge"));
  expect(button.border).toBe("1px");
  expect(button.shadow).not.toBe("none");
  expect(label.border).toBe("0px");
  expect(label.shadow).toBe("none");
  expect(label.radius).not.toBe(button.radius);
  // The print button carries a printer pictogram, like the scan buttons carry theirs.
  await expect(page.locator(".test-page-button svg.button-icon")).toHaveCount(1);
});

test("diagnoses a healthy scanner: every check passes and its glass is described", async () => {
  launched = await launch({ fixtures: "ready" });
  const { page } = launched;
  await openScanner(page);
  const scanner = page.locator("#page-device .scanner");
  await expect(scanner.locator(".badge")).toHaveText("Ready to scan");
  await expect(scanner.locator(".device-verdict")).toHaveCount(0);
  await expect(scanner.locator(".checks-summary")).toHaveText(/3.*3/);
  await expect(scanner.locator(".checks")).toHaveAttribute("data-severity", "ok");
  await expect(scanner.locator(".finding-title")).toHaveText([
    "The scanner is connected over USB",
    "macOS offers the scanner for scanning",
    "The scanner answers",
  ]);
  await expect(scanner.locator(".finding-detail")).toHaveText(["glass 216 × 297 mm, up to 4800 dpi"]);
  await expect(scanner.locator(".scanner-about .about-value")).toContainText(["216 × 297 mm", "up to 4800 dpi"]);
  await expect(scanner).not.toContainText("not supported");
});

test("says why a scanner on USB cannot scan, and still lets the user try", async () => {
  launched = await launch({ fixtures: "scanner-busy" });
  const { page } = launched;
  // The Overview shows the problem on the scanner's row, never in its own banner.
  await expect(page.locator("#verdict")).toBeEmpty();
  await expect(page.locator("#devices .device-row").nth(1)).toContainText("The scanner does not answer");
  await openScanner(page);
  const scanner = page.locator("#page-device .scanner");
  await expect(scanner.locator(".device-verdict .verdict-text")).toHaveText("The scanner does not answer");
  await expect(scanner.locator(".device-verdict .verdict-recommendation")).toHaveText(
    "Close other apps that use the scanner, then unplug it and plug it in again",
  );
  await expect(scanner.locator(".checks")).toHaveAttribute("data-severity", "error");
  const failed = scanner.locator('.finding[data-severity="error"]');
  await expect(failed.locator(".finding-title")).toHaveText(["The scanner does not answer"]);
  await expect(failed.locator(".finding-detail")).toHaveText(["The scanner is in use by another app"]);
  await expect(scanner.locator(".scan-button").first()).toBeEnabled();
  await expect(scanner.locator(".scanner-about")).not.toContainText("dpi");
});

test("keeps the scanner checks collapsed across refreshes once the user closes them", async () => {
  launched = await launch({ fixtures: "ready" });
  const { page } = launched;
  await openScanner(page);
  await page.locator(".scanner .checks-summary").click();
  await expect(page.locator(".scanner .checks")).not.toHaveAttribute("open", "");
  await page.locator(".tabs .tab").first().click();
  await page.locator("#refresh").click();
  await openScanner(page);
  await expect(page.locator(".scanner .checks")).not.toHaveAttribute("open", "");
});
