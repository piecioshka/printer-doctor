// Writes the commit and commit date into src/build-info.json, so the packaged
// app can show its build in the settings (it has no git to ask).
const { execFileSync } = require("node:child_process");
const { writeFileSync } = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const [commit, date] = execFileSync("git", ["log", "-1", "--format=%h%n%cI"], { cwd: root, encoding: "utf8" })
  .trim()
  .split("\n");
writeFileSync(path.join(root, "src", "build-info.json"), `${JSON.stringify({ commit, date }, null, 2)}\n`);
console.log(`Build info: ${commit} (${date})`);
