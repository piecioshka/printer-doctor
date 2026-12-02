const { DEFAULT_LANGUAGE, translator } = require("../i18n");

const SUFFIX = /-(report|warning|error)$/;

const ERROR = "error";
const WARNING = "warning";

const REPLACE_TONER_STEPS = [1, 2, 3, 4, 5, 6, 7].map((step) => `steps.replaceToner.${step}`);

const STEPS = {
  "toner-empty": REPLACE_TONER_STEPS,
  "marker-supply-empty": REPLACE_TONER_STEPS,
  "com.brother.marker-supply-empty": REPLACE_TONER_STEPS,
};

/** Severity and, for some reasons, the command (never translated) for each known reason base. */
const TABLE = {
  "toner-empty": [ERROR],
  "marker-supply-empty": [ERROR],
  "com.brother.marker-supply-empty": [ERROR],
  "media-empty": [ERROR],
  "media-jam": [ERROR],
  "media-needed": [ERROR],
  "cover-open": [ERROR],
  "door-open": [ERROR],
  "input-tray-missing": [ERROR],
  offline: [ERROR],
  paused: [ERROR, "cupsenable"],
  stopped: [ERROR, "cupsenable"],
  "toner-low": [WARNING],
  "marker-supply-low": [WARNING],
  "com.brother.generic": [WARNING],
  "connecting-to-device": [WARNING],
  other: [WARNING],
  none: ["info"],
};

/** A printer reason keyword with its severity and texts in `lang`; the keyword itself stays raw. */
function describeReason(keyword, lang = DEFAULT_LANGUAGE) {
  const t = translator(lang);
  const base = keyword.replace(SUFFIX, "");
  const entry = TABLE[Object.hasOwn(TABLE, base) ? base : ""];
  if (!entry) {
    return {
      keyword,
      base,
      severity: WARNING,
      title: t("reason.unknown.title", { keyword }),
      recommendation: t("reason.unknown.recommendation"),
      steps: null,
    };
  }
  const [severity, command] = entry;
  const reason = {
    keyword,
    base,
    severity,
    title: t(`reason.${base}.title`),
    recommendation: t(`reason.${base}.recommendation`),
    steps: STEPS[base]?.map((key) => t(key)) ?? null,
  };
  if (command) {
    reason.command = command;
  }
  return reason;
}

module.exports = { describeReason };
