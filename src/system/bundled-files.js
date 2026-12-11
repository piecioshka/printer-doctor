/** Files shipped inside the app, as path parts from the repo root; each one must exist there. */
const BUNDLED_FILES = {
  testPage: ["assets", "test-page.pdf"],
  jobsRequest: ["src", "system", "get-jobs-all.test"],
  jobRequest: ["src", "system", "get-job-state.test"],
  reportLevels: ["src", "system", "report-levels.command"],
};

/** One of ipptool's own request files: ipptool finds it by name, so it is never bundled or copied. */
const PRINTER_REQUEST = "get-printer-attributes.test";

module.exports = { BUNDLED_FILES, PRINTER_REQUEST };
