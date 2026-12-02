const { DEFAULT_LANGUAGE, translate } = require("../i18n");

const CATEGORY_ORDER = ["visibility", "queue", "device", "jobs", "warnings"];

function firstOf(findings, severity) {
  for (const category of CATEGORY_ORDER) {
    const found = findings.find((finding) => finding.category === category && finding.severity === severity);
    if (found) {
      return found;
    }
  }
  return null;
}

/** The most severe Finding; within a category the first one in emission order. `null` when all passed. */
function pickFinding(findings) {
  return firstOf(findings, "error") ?? firstOf(findings, "warning");
}

/** The Verdict: the Finding's title with its Recommendation, steps, command and time. */
function verdictOf(found, text = found?.title, lang = DEFAULT_LANGUAGE) {
  if (!found) {
    return {
      severity: "ok",
      text: translate(lang, "verdict.ready"),
      recommendation: null,
      steps: null,
      command: null,
      reportedAt: null,
    };
  }
  return {
    severity: found.severity,
    text,
    recommendation: found.recommendation ?? null,
    steps: found.steps ?? null,
    command: found.command ?? null,
    reportedAt: found.reportedAt ?? null,
  };
}

function pickVerdict(findings, lang = DEFAULT_LANGUAGE) {
  const found = pickFinding(findings);
  return verdictOf(found, found?.title, lang);
}

module.exports = { pickFinding, pickVerdict, verdictOf };
