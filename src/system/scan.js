const HELPER_TIMEOUT_S = 180;
/** A little longer than the helper's own limit, so the helper gets to say why it gave up. */
const RUN_TIMEOUT_MS = (HELPER_TIMEOUT_S + 15) * 1000;

/** What each scan button asks the scanner for. */
const SCAN_PRESETS = {
  document: { format: "pdf", dpi: 300, extension: "pdf" },
  photo: { format: "jpeg", dpi: 600, extension: "jpg" },
};

/** An error with a `code` the renderer words in the user's language. */
function codedError(code, message) {
  return Object.assign(new Error(message), { code });
}

/** `ippusb://<uuid>` -> the uuid the system also uses for the scanner, `null` for any other URI. */
function scannerUuid(uri) {
  const match = /^ippusb:\/\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.exec(uri ?? "");
  return match ? match[1] : null;
}

/** The helper prints one JSON object per line; anything else is skipped. */
function parseEvents(stdout) {
  const events = [];
  for (const line of stdout.split("\n")) {
    try {
      const event = JSON.parse(line);
      if (event && typeof event === "object") {
        events.push(event);
      }
    } catch {
      // Not a JSON line.
    }
  }
  return events;
}

/**
 * Scans the whole glass of one scanner into `outPath` with the preset of `kind`. The scanner is
 * found by `uuid`, or by `name` when the queue has no uuid. `run` is injected, so tests never
 * touch a real scanner.
 */
async function scanPage({ run, helperPath, kind, outPath, uuid = null, name = null }) {
  const preset = SCAN_PRESETS[kind];
  if (!preset) {
    throw codedError("badKind", `Unknown scan kind: ${kind}`);
  }
  const target = uuid ? ["--uuid", uuid] : name ? ["--name", name] : [];
  const args = [
    "scan",
    "--out",
    outPath,
    "--format",
    preset.format,
    "--dpi",
    String(preset.dpi),
    "--timeout",
    String(HELPER_TIMEOUT_S),
    ...target,
  ];
  const result = await run(helperPath, args, { timeout: RUN_TIMEOUT_MS });
  const last = parseEvents(result.stdout).pop();
  if (last?.event === "done" && typeof last.path === "string") {
    return { path: last.path };
  }
  if (last?.event === "error") {
    throw codedError(last.code ?? "helper", last.message ?? "The scan failed");
  }
  // The helper did not start, was killed, or ended without saying anything.
  throw codedError("helper", result.stderr.trim() || "The scan helper did not answer");
}

module.exports = { SCAN_PRESETS, scanPage, scannerUuid, parseEvents };
