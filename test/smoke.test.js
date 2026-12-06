test("package version is a plain semver version", () => {
  expect(require("../package.json").version).toMatch(/^\d+\.\d+\.\d+$/);
});
