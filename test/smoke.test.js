test("package version is the initial one", () => {
  expect(require("../package.json").version).toBe("0.1.0");
});
