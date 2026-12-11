const { test, expect } = require("@playwright/test");
const { launch, openPrinter, switchLanguage } = require("./helpers");

const FIXTURES = "toner-empty";

let launched = null;

test.afterEach(async () => {
  await launched?.app.close();
  launched = null;
});

const settingsLabel = (app) => app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById("settings")?.label);
const lang = (page) => page.locator("html");
// The status tag of the first device row on the Overview: the title of the printer's Verdict.
const verdictText = (page) => page.locator("#devices .device-row-summary").first();

test("starts in English even when the system language is Polish", async () => {
  launched = await launch({ fixtures: FIXTURES, env: { LANG: "pl_PL.UTF-8", LC_ALL: "pl_PL.UTF-8" } });
  const { app, page } = launched;
  await expect(verdictText(page)).toHaveText("Toner is empty");
  await expect(page.locator(".language-toggle")).toHaveCount(0);
  await expect(page.locator("#refresh")).toHaveText("Refresh devices");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  expect(await settingsLabel(app)).toBe("Settings…");
});

test("Settings > Language switches the UI, the diagnosis and the menu to Polish, and a restart keeps it", async () => {
  launched = await launch({ fixtures: FIXTURES });
  const { app, page, dataDir } = launched;
  await expect(verdictText(page)).toHaveText("Toner is empty");
  await switchLanguage(page, "pl");

  await expect(verdictText(page)).toHaveText("Toner jest pusty");
  await expect(page.locator("#refresh")).toHaveText("Odśwież urządzenia");
  await expect(page.locator(".page-title").first()).toHaveText("Diagnoza");
  await expect(page.locator(".topbar-link")).toHaveText("Ustawienia");
  await expect(page.locator(".tabs .tab .tab-label").first()).toHaveText("Przegląd");
  await expect(page.locator("#checked")).toHaveText(/^Sprawdzono \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "pl");
  expect(await page.evaluate(() => localStorage.getItem("printer-doctor:lang"))).toBe("pl");
  await expect.poll(() => settingsLabel(app)).toBe("Ustawienia…");

  // The scanner page and the printer page are Polish too; raw codes stay as the printer sent them.
  await page.locator(".tabs .tab").nth(2).click();
  await expect(page.locator(".scanner .finding-title")).toHaveText(["Skaner nie jest podłączony przez USB"]);
  await openPrinter(page);
  await expect(page.locator(".printer .verdict-recommendation")).toHaveText("Wymień kasetę z tonerem.");
  await expect(page.locator(".printer .verdict-steps li")).toHaveCount(7);
  await expect(page.locator("#page-device .test-page-button").first()).toHaveText("Wydrukuj stronę testową");
  await expect(page.locator("#page-device .finding-code").first()).toHaveText(/^[a-z.-]+$/);
  await page.keyboard.press("?");
  await expect(page.locator(".shortcuts-title")).toHaveText("Skróty klawiszowe");
  await expect(page.locator(".shortcut span").first()).toHaveText("Ustawienia");
  await page.keyboard.press("Escape");

  await app.close();
  launched = await launch({ fixtures: FIXTURES, dataDir });
  const restarted = launched;
  await expect(verdictText(restarted.page)).toHaveText("Toner jest pusty");
  await expect(lang(restarted.page)).toHaveAttribute("lang", "pl");
  await expect.poll(() => settingsLabel(restarted.app)).toBe("Ustawienia…");

  // Load once more while watching the DOM: no English text is ever painted.
  await restarted.app.context().addInitScript(() => {
    window.seen = { verdicts: [], refresh: [] };
    new MutationObserver(() => {
      const verdict = document.querySelector("#devices .device-row-summary");
      if (verdict) {
        window.seen.verdicts.push(verdict.textContent);
      }
      const pending = document.documentElement.classList.contains("i18n-pending");
      const refresh = document.querySelector("#refresh");
      if (refresh && !pending) {
        window.seen.refresh.push(refresh.textContent.trim());
      }
    }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
  });
  await restarted.page.reload();
  await expect(verdictText(restarted.page)).toHaveText("Toner jest pusty");
  const seen = await restarted.page.evaluate(() => window.seen);
  expect(seen.verdicts.length).toBeGreaterThan(0);
  expect(new Set(seen.verdicts)).toEqual(new Set(["Toner jest pusty"]));
  expect(seen.refresh).not.toContain("Refresh devices");
});

test("the Language section in Settings switches back to English", async () => {
  launched = await launch({ fixtures: FIXTURES });
  const { app, page } = launched;
  await switchLanguage(page, "pl");
  await expect(verdictText(page)).toHaveText("Toner jest pusty");
  await page.locator(".topbar-link").click();
  const section = page.locator(".settings-language");
  await expect(section.locator(".settings-heading")).toHaveText("Język");
  // The Language section comes before Data, Uninstall and About.
  const headings = await page.locator("#page-settings .settings-heading").allTextContents();
  expect(headings).toEqual(["Uruchamianie", "Język", "Dane", "Odinstalowanie", "Informacje"]);
  await expect(section.locator("[data-lang='pl']")).toHaveAttribute("aria-pressed", "true");

  await section.locator("[data-lang='en']").click();
  await expect(section.locator("[data-lang='en']")).toHaveAttribute("aria-pressed", "true");
  await expect(section.locator("[data-lang='pl']")).toHaveAttribute("aria-pressed", "false");
  await expect(lang(page)).toHaveAttribute("lang", "en");
  await expect(page.locator("#page-settings .page-title")).toHaveText("Settings");
  expect(await page.evaluate(() => localStorage.getItem("printer-doctor:lang"))).toBe("en");
  await expect.poll(() => settingsLabel(app)).toBe("Settings…");
  await page.locator(".tabs .tab").first().click();
  await expect(verdictText(page)).toHaveText("Toner is empty");
});

test("an unknown stored language falls back to English", async () => {
  launched = await launch({ fixtures: FIXTURES });
  const { page, dataDir } = launched;
  await expect(verdictText(page)).toHaveText("Toner is empty");
  await page.evaluate(() => localStorage.setItem("printer-doctor:lang", "de"));
  await launched.app.close();
  launched = await launch({ fixtures: FIXTURES, dataDir });
  await expect(verdictText(launched.page)).toHaveText("Toner is empty");
  await expect(lang(launched.page)).toHaveAttribute("lang", "en");
});

test("the test page dialog and note follow the Polish choice", async () => {
  launched = await launch({ fixtures: FIXTURES });
  const { app, page } = launched;
  await switchLanguage(page, "pl");
  await expect(verdictText(page)).toHaveText("Toner jest pusty");
  await app.evaluate(({ dialog }) => {
    globalThis.dialogCalls = [];
    dialog.showMessageBox = async (...args) => {
      globalThis.dialogCalls.push(args[args.length - 1]);
      return { response: 0 };
    };
  });
  await page.locator(".tabs .tab").nth(1).click();
  await page.locator(".printer-head .test-page-button").click();
  await expect(page.locator(".test-page-note")).toHaveText(
    "System uznaje stronę za wydrukowaną, gdy tylko wyśle do niej dane; sprawdź, czy kartka wyszła z drukarki.",
  );
  const [call] = await app.evaluate(() => globalThis.dialogCalls);
  expect(call.buttons).toEqual(["Wydrukuj stronę testową", "Anuluj"]);
  expect(call.message).toBe("Wydrukować stronę testową na drukarce Brother HL-1210W series?");

  // The note was kept as a result, so switching back words it in English.
  await switchLanguage(page, "en");
  await expect(page.locator(".test-page-note")).toHaveText(/check that paper came out/);
});

test("falls back to built-in English texts when the dictionary cannot be loaded", async () => {
  launched = await launch({ fixtures: FIXTURES });
  const { app, page } = launched;
  await expect(verdictText(page)).toHaveText("Toner is empty");
  await page.evaluate(() => localStorage.setItem("printer-doctor:lang", "pl"));
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler("i18n:dictionary");
    ipcMain.handle("i18n:dictionary", () => {
      throw new Error("no dictionary");
    });
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text());
    }
  });
  await page.reload();
  await expect(verdictText(page)).toHaveText("Toner is empty");
  await expect(page.locator("#refresh")).toHaveText("Refresh devices");
  await expect(page.locator(".tabs .tab .tab-label").first()).toHaveText("Overview");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator("html")).not.toHaveClass(/i18n-pending/);
  expect(errors.filter((text) => !text.includes("no dictionary"))).toEqual([]);
  expect(errors.some((text) => /Uncaught|unhandled/i.test(text))).toBe(false);
});
