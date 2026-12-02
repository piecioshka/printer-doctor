const { test, expect } = require("@playwright/test");
const { launch } = require("./helpers");

let launched;

test.afterEach(async () => {
  await launched.app.close();
});

test("diagnoses a printer with an empty toner from fixtures", async () => {
  launched = await launch({ fixtures: "toner-empty" });
  const result = await launched.page.evaluate(() => window.app.diagnose());
  expect(result.verdict.text).toBe("Toner is empty");
  expect(typeof result.checkedAt).toBe("string");
});
