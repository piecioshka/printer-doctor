const { parseEvents } = require("./scan");

/** A little longer than the helper's own limit, so the helper gets to say why it gave up. */
const RUN_TIMEOUT_MS = 15_000;
const MM_PER_INCH = 25.4;

const positive = (value) => (typeof value === "number" && value > 0 ? value : null);

/** The glass in whole millimeters and the highest resolution, from what the helper printed. */
function capabilitiesOf(event) {
  const width = positive(event.width);
  const height = positive(event.height);
  const resolutions = Array.isArray(event.resolutions) ? event.resolutions.filter(positive) : [];
  return {
    widthMm: width === null ? null : Math.round(width * MM_PER_INCH),
    heightMm: height === null ? null : Math.round(height * MM_PER_INCH),
    maxDpi: resolutions.length > 0 ? Math.max(...resolutions) : null,
  };
}

/**
 * Asks one scanner to open a session and describe itself, without scanning. The scanner is found
 * by `uuid`, or by `name` when the queue has no uuid. Gives `{ status: "ok", ...capabilities }`,
 * `{ status: <helper error code>, message }` when the scanner did not get that far, and `null`
 * when the helper itself did not answer (nothing is known then). `run` is injected.
 */
async function probeScanner({ run, helperPath, uuid = null, name = null }) {
  const target = uuid ? ["--uuid", uuid] : name ? ["--name", name] : [];
  const result = await run(helperPath, ["probe", ...target], { timeout: RUN_TIMEOUT_MS });
  const last = parseEvents(result.stdout).pop();
  if (last?.event === "probe") {
    return { status: "ok", ...capabilitiesOf(last) };
  }
  if (last?.event === "error" && typeof last.code === "string") {
    return { status: last.code, message: typeof last.message === "string" ? last.message : "" };
  }
  return null;
}

module.exports = { probeScanner };
