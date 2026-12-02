const { test, expect } = require("@playwright/test");
const { launch } = require("./helpers");

let launched;

test.beforeEach(async () => {
  launched = await launch({ fixtures: "toner-empty" });
  await expect(launched.page.locator(".tabs .tab:not([hidden])")).toHaveCount(3);
});

test.afterEach(async () => {
  await launched.app.close();
});

const selected = (page) => page.locator(".tabs .tab[aria-selected='true'] .tab-label");

test("Settings… in the app menu has Cmd+, and opens the settings view", async () => {
  const { app, page } = launched;
  const item = await app.evaluate(({ Menu }) => {
    const found = Menu.getApplicationMenu().getMenuItemById("settings");
    return { accelerator: found?.accelerator, label: found?.label };
  });
  expect(item).toEqual({ accelerator: "CommandOrControl+,", label: "Settings…" });
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById("settings").click());
  await expect(page.locator("#page-settings")).toBeVisible();
});

test("the app menu keeps the standard roles", async () => {
  const roles = await launched.app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu().items.flatMap((item) => item.submenu.items.map((sub) => sub.role)),
  );
  for (const role of ["about", "hide", "quit", "copy", "paste", "minimize"]) {
    expect(roles).toContain(role);
  }
});

test("? opens the cheat sheet with every shortcut, Esc closes it and returns focus", async () => {
  const { page } = launched;
  const dialog = page.locator("dialog.shortcuts");
  await expect(dialog).toBeHidden();
  await page.evaluate(() => document.querySelector(".topbar-link").focus());
  await page.keyboard.press("?");
  await expect(dialog).toBeVisible();
  const rows = await dialog.locator(".shortcut").evaluateAll((items) =>
    items.map((item) => ({
      label: item.querySelector("span").textContent,
      keys: [...item.querySelectorAll("kbd")].map((kbd) => kbd.textContent).join(" "),
    })),
  );
  expect(rows).toEqual([
    { label: "Settings", keys: "⌘ ," },
    { label: "Select tab 1-9", keys: "⌘ 1-9" },
    { label: "Next tab", keys: "⌃ ⇥" },
    { label: "Previous tab", keys: "⌃ ⇧ ⇥" },
    { label: "Keyboard shortcuts", keys: "?" },
    { label: "Close", keys: "Esc" },
  ]);
  expect(rows.some((row) => row.label === "Refresh")).toBe(false);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(() => document.activeElement?.className)).toContain("topbar-link");
});

test("? typed in a text field does not open the cheat sheet", async () => {
  const { page } = launched;
  await page.evaluate(() => {
    const input = document.createElement("input");
    input.className = "probe";
    document.body.append(input);
    input.focus();
  });
  await page.keyboard.press("?");
  await expect(page.locator("dialog.shortcuts")).toBeHidden();
  await expect(page.locator(".probe")).toHaveValue("?");
});

test("Cmd+2 selects the second tab, Cmd+1 goes back to Overview, Cmd+9 does nothing", async () => {
  const { page } = launched;
  await page.keyboard.press("Meta+2");
  await expect(selected(page)).toHaveText("Brother HL-1210W series");
  await page.keyboard.press("Meta+9");
  await expect(selected(page)).toHaveText("Brother HL-1210W series");
  await page.keyboard.press("Meta+1");
  await expect(selected(page)).toHaveText("Overview");
  await expect(page.locator("#page-home")).toBeVisible();
});

test("Ctrl+Tab and Ctrl+Shift+Tab cycle through the tabs with wrap-around", async () => {
  const { page } = launched;
  await page.keyboard.press("Control+Tab");
  await expect(selected(page)).toHaveText("Brother HL-1210W series");
  await page.keyboard.press("Control+Tab");
  await expect(selected(page)).toHaveText("Canon LiDE 400");
  await page.keyboard.press("Control+Tab");
  await expect(selected(page)).toHaveText("Overview");
  await page.keyboard.press("Control+Shift+Tab");
  await expect(selected(page)).toHaveText("Canon LiDE 400");
  await page.keyboard.press("Control+Shift+Tab");
  await expect(selected(page)).toHaveText("Brother HL-1210W series");
});

test("tab shortcuts do nothing behind the open cheat sheet", async () => {
  const { page } = launched;
  await page.keyboard.press("?");
  await expect(page.locator("dialog.shortcuts")).toBeVisible();
  await page.keyboard.press("Meta+2");
  await page.keyboard.press("Control+Tab");
  await expect(selected(page)).toHaveText("Overview");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Meta+2");
  await expect(selected(page)).toHaveText("Brother HL-1210W series");
});

test("a route change from the menu closes the cheat sheet", async () => {
  const { page } = launched;
  await page.keyboard.press("?");
  await expect(page.locator("dialog.shortcuts")).toBeVisible();
  await page.evaluate(() => {
    location.hash = "#/settings";
  });
  await expect(page.locator("dialog.shortcuts")).toBeHidden();
});
