const { existsSync, readFileSync } = require("node:fs");
const path = require("node:path");
const { BUNDLED_FILES, PRINTER_REQUEST } = require("../src/system/bundled-files");

const root = path.join(__dirname, "..");

describe("bundled files", () => {
  it.each(Object.entries(BUNDLED_FILES))("%s exists in the repo", (_name, parts) => {
    expect(existsSync(path.join(root, ...parts))).toBe(true);
  });

  it("asks ipptool for the printer request by its built-in name", () => {
    expect(PRINTER_REQUEST).toBe("get-printer-attributes.test");
    expect(Object.keys(BUNDLED_FILES)).not.toContain("printer");
  });

  it("only resolves bundled files from the list in the feature", () => {
    const source = readFileSync(path.join(root, "src", "features", "diagnosis.feature.js"), "utf8");
    const args = [...source.matchAll(/resolveBundledFile\(([^)]*)\)/g)].map((match) => match[1].trim());
    const calls = args.filter((arg) => arg !== "parts");
    expect(calls.length).toBeGreaterThan(0);
    for (const arg of calls) {
      expect(arg).toMatch(/^BUNDLED_FILES\.\w+$/);
      expect(BUNDLED_FILES).toHaveProperty(arg.replace("BUNDLED_FILES.", ""));
    }
  });
});
