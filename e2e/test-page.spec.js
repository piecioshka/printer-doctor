const { test, expect } = require("@playwright/test");
const { launch, openPrinter } = require("./helpers");

let launched;

test.afterEach(async () => {
  await launched.app.close();
});

/** Replaces the confirmation dialog: `response` 0 confirms, 1 cancels. Counts the calls. */
async function stubDialog(app, response) {
  await app.evaluate(({ dialog }, answer) => {
    globalThis.dialogCalls = [];
    dialog.showMessageBox = async (...args) => {
      globalThis.dialogCalls.push(args[args.length - 1]);
      return { response: answer };
    };
  }, response);
}

test("shows the button on the printer header only, not in the checks", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { page } = launched;
  await openPrinter(page);
  const buttons = page.locator(".printer .test-page-button");
  await expect(buttons.first()).toBeVisible();
  await expect(buttons).toHaveCount(1);
  await expect(page.locator(".printer-head .test-page-button")).toHaveText("Print test page");
  await expect(page.locator(".printer-head .test-page-button")).toHaveAttribute(
    "data-queue",
    "Brother_HL_1210W_series",
  );
  await expect(page.locator(".finding .test-page-button")).toHaveCount(0);
});

test("prints a test page, then shows the fresh status and the paper note", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { app, page } = launched;
  await openPrinter(page);
  await stubDialog(app, 0);
  const stale = page.locator(".finding", { hasText: "The printer status is from" });
  await expect(stale).toBeVisible();
  const before = await page.locator(".finding-date").first().textContent();
  await page.locator(".printer-head .test-page-button").click();
  await expect(page.locator(".test-page-note")).toHaveText(/check that paper came out/);
  await expect(stale).toHaveCount(0);
  const after = await page.locator(".finding-date").first().textContent();
  expect(after).not.toBe(before);
  await expect(page.locator(".printer .finding", { hasText: /toner/i }).first()).toBeVisible();
  await expect(page.locator(".printer-head .test-page-button")).toHaveText("Print test page");
  const calls = await app.evaluate(() => globalThis.dialogCalls);
  expect(calls).toHaveLength(1);
  expect(calls[0].message).toContain("Brother HL");
  expect(calls[0].defaultId).toBe(calls[0].cancelId);
});

test("shows the working label while the page prints", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { app, page } = launched;
  await openPrinter(page);
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = () => new Promise((resolve) => setTimeout(() => resolve({ response: 0 }), 800));
  });
  const button = page.locator(".printer-head .test-page-button");
  await button.click();
  await expect(button).toHaveText("Printing test page…");
  await expect(button).toBeDisabled();
  await expect(button).toHaveAttribute("aria-busy", "true");
  await expect(page.locator(".test-page-note")).toBeVisible();
});

test("cancel in the dialog changes nothing", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { app, page } = launched;
  await openPrinter(page);
  await stubDialog(app, 1);
  const stale = page.locator(".finding", { hasText: "The printer status is from" });
  await expect(stale).toBeVisible();
  await page.locator(".printer-head .test-page-button").click();
  await expect.poll(() => app.evaluate(() => globalThis.dialogCalls.length)).toBe(1);
  await expect(page.locator(".test-page-note")).toHaveCount(0);
  await expect(stale).toBeVisible();
  await expect(page.locator(".printer-head .test-page-button")).toHaveText("Print test page");
});

test("refuses a queue that is not a printer queue", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { app, page } = launched;
  await stubDialog(app, 0);
  await openPrinter(page);
  const result = await page.evaluate(() => window.app.printTestPage("Canon_LiDE_400"));
  expect(result.status).toBe("error");
  expect(await app.evaluate(() => globalThis.dialogCalls.length)).toBe(0);
});

test("shows a failed print as an error with an icon", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { app, page } = launched;
  await openPrinter(page);
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler("diagnosis:print-test-page");
    ipcMain.handle("diagnosis:print-test-page", () => ({ status: "error", message: "ENOENT test" }));
  });
  await page.locator(".printer-head .test-page-button").click();
  const note = page.locator(".test-page-note.is-error");
  await expect(note).toBeVisible();
  await expect(note).toHaveAttribute("role", "alert");
  await expect(note.locator("svg")).toBeVisible();
  await expect(note).toContainText("ENOENT test");
  const colors = await page.evaluate(() => {
    const hex = getComputedStyle(document.documentElement).getPropertyValue("--danger").trim();
    const [r, g, b] = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16));
    return {
      note: getComputedStyle(document.querySelector(".test-page-note.is-error")).color,
      danger: `rgb(${r}, ${g}, ${b})`,
    };
  });
  expect(colors.note).toBe(colors.danger);
});

test("shows an aborted job as an error too", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { app, page } = launched;
  await openPrinter(page);
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler("diagnosis:print-test-page");
    ipcMain.handle("diagnosis:print-test-page", () => ({ status: "done", jobId: 1, state: "aborted", reasons: [] }));
  });
  await page.locator(".printer-head .test-page-button").click();
  await expect(page.locator(".test-page-note.is-error")).toContainText("Aborted");
});

test("a completed print shows the note without the error look", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { app, page } = launched;
  await openPrinter(page);
  await stubDialog(app, 0);
  await page.locator(".printer-head .test-page-button").click();
  const note = page.locator(".test-page-note");
  await expect(note).toHaveText(/check that paper came out/);
  await expect(note).not.toHaveClass(/is-error/);
  await expect(note).not.toHaveAttribute("role", "alert");
});

test("disables the button with a reason when no queue can print", async () => {
  launched = await launch({ fixtures: "unplugged" });
  const { page } = launched;
  await openPrinter(page);
  const button = page.locator(".printer-head .test-page-button");
  await expect(button).toBeDisabled();
  await expect(button).toHaveAttribute("title", /not seen on USB/);
  await expect(page.locator(".test-page-blocked")).toContainText("not seen on USB");
});

test("a timed-out job says it is still queued and offers the cancel command", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const { app, page } = launched;
  await openPrinter(page);
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler("diagnosis:print-test-page");
    ipcMain.handle("diagnosis:print-test-page", () => ({
      status: "done",
      jobId: 77,
      state: "timed-out",
      reasons: [],
    }));
  });
  await page.locator(".printer-head .test-page-button").click();
  const note = page.locator(".test-page-note.is-error");
  await expect(note).toContainText("still waiting in the queue");
  await expect(page.locator(".test-page-note-wrap .command-text")).toHaveText("cancel Brother_HL_1210W_series-77");
});
