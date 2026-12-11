const { describeReason } = require("./reasons");
const { formatDate } = require("./format-date");
const { DEFAULT_LANGUAGE, translator } = require("../i18n");

const STUCK_AFTER_MS = 10 * 60 * 1000;
const LOW_SUPPLY_LEVEL = 10;
const RECENT_ERRORS_MS = 7 * 24 * 60 * 60 * 1000;
const STALE_AFTER_MS = 60 * 60 * 1000;
const MAX_JOB_COMMANDS = 5;
const EMPTY_TONER = new Set(["toner-empty", "marker-supply-empty", "com.brother.marker-supply-empty"]);
const LOW_TONER = new Set(["toner-low", "marker-supply-low"]);
const EMPTY_SUPPLY = new Set(["marker-supply-empty", "com.brother.marker-supply-empty"]);
const SUPPLY_REASONS = new Set([...EMPTY_TONER, ...LOW_TONER]);
// Brother drivers raise this blank warning together with the toner reasons.
const SUPPLY_COMPANION = "com.brother.generic";

/**
 * One Finding. `extra` may set `steps` (numbered instructions), `reportedAt` (when the
 * printer reported it), `loggedAt` (when the CUPS log recorded it) and `code` (the raw
 * printer reason keyword).
 */
function finding(check, category, severity, queue, title, detail, recommendation = null, command = null, extra = {}) {
  return {
    check,
    category,
    severity,
    queue,
    title,
    detail,
    recommendation,
    command,
    steps: null,
    reportedAt: null,
    loggedAt: null,
    code: null,
    ...extra,
  };
}

const ok = (check, category, queue, title, extra) =>
  finding(check, category, "ok", queue, title, "", null, null, extra);

function usbConnection(printer, t) {
  // Unknown (no serial to match) is not a pass, so it gives no Finding at all.
  if (!printer.queues.some((queue) => queue.connection === "usb") || printer.usbConnected === null) {
    return [];
  }
  if (printer.usbConnected === false) {
    return [
      finding(
        "usb-connection",
        "visibility",
        "error",
        null,
        t("check.usb.missing.title"),
        t("check.usb.missing.detail"),
        t("check.usb.missing.recommendation"),
      ),
    ];
  }
  return [ok("usb-connection", "visibility", null, t("check.usb.ok"))];
}

function networkReachable(printer, t) {
  return printer.queues
    .filter((queue) => queue.connection === "network")
    .map((queue) => {
      const offline = queue.reasons.some((reason) => describeReason(reason).base === "offline");
      return offline
        ? finding(
            "network-reachable",
            "visibility",
            "error",
            queue.name,
            t("check.network.offline.title"),
            t("check.network.offline.detail", { queue: queue.name }),
            t("check.network.offline.recommendation"),
            null,
            { reportedAt: queue.reportedAt },
          )
        : ok("network-reachable", "visibility", queue.name, t("check.network.ok"), {
            reportedAt: queue.reportedAt,
          });
    });
}

function queueProblems(queue, t) {
  const at = { reportedAt: queue.reportedAt };
  const problems = [];
  if (queue.readError) {
    problems.push(
      finding(
        "queue-state",
        "queue",
        "error",
        queue.name,
        t("check.queue.readError.title"),
        queue.readError,
        t("check.queue.readError.recommendation"),
        null,
        at,
      ),
    );
  } else if (queue.state === "unknown") {
    problems.push(
      finding(
        "queue-state",
        "queue",
        "warning",
        queue.name,
        t("check.queue.unknown.title"),
        t("check.queue.unknown.detail", { queue: queue.name }),
        t("check.queue.unknown.recommendation"),
        null,
        at,
      ),
    );
  }
  if (queue.state === "stopped") {
    problems.push(
      finding(
        "queue-state",
        "queue",
        "error",
        queue.name,
        t("check.queue.stopped.title"),
        t("check.queue.stopped.detail", { queue: queue.name }),
        t("check.queue.stopped.recommendation"),
        `cupsenable ${queue.name}`,
        at,
      ),
    );
  }
  if (queue.acceptingJobs === false) {
    problems.push(
      finding(
        "queue-state",
        "queue",
        "error",
        queue.name,
        t("check.queue.rejecting.title"),
        t("check.queue.rejecting.detail", { queue: queue.name }),
        t("check.queue.rejecting.recommendation"),
        `cupsaccept ${queue.name}`,
        at,
      ),
    );
  }
  return problems;
}

function queueState(printer, t) {
  return printer.queues.flatMap((queue) => {
    const problems = queueProblems(queue, t);
    return problems.length > 0
      ? problems
      : [ok("queue-state", "queue", queue.name, t("check.queue.ok"), { reportedAt: queue.reportedAt })];
  });
}

/**
 * True when every Supply has a known level above the low mark. Some drivers (Brother over USB) add
 * toner reasons but never remove them, so after a cartridge swap only the level tells the truth.
 */
function suppliesAreFine(printer) {
  return (
    printer.supplies.length > 0 &&
    printer.supplies.every((supply) => supply.level !== null && supply.level > LOW_SUPPLY_LEVEL)
  );
}

/** The reasons of a queue without the supply reasons the levels contradict. */
function liveReasons(printer, queue) {
  if (!suppliesAreFine(printer)) {
    return queue.reasons;
  }
  const bases = queue.reasons.map((keyword) => describeReason(keyword).base);
  const dropped = bases.filter((base) => SUPPLY_REASONS.has(base));
  const kept = queue.reasons.filter((_keyword, index) => !SUPPLY_REASONS.has(bases[index]));
  if (dropped.length === 0) {
    return kept;
  }
  return kept.filter((keyword) => describeReason(keyword).base !== SUPPLY_COMPANION);
}

function reasonBases(printer) {
  return new Set(
    printer.queues.flatMap((queue) => liveReasons(printer, queue).map((keyword) => describeReason(keyword).base)),
  );
}

function reportsEmptyToner(printer) {
  return [...reasonBases(printer)].some((base) => EMPTY_TONER.has(base));
}

/** A reason another Finding already says, so showing it again would only add noise. */
function isRepeated(base, queue, bases) {
  const emptyToner = [...bases].some((known) => EMPTY_TONER.has(known));
  return (
    (emptyToner && LOW_TONER.has(base)) ||
    (bases.has("toner-empty") && EMPTY_SUPPLY.has(base)) ||
    ((base === "stopped" || base === "paused") && queue.state === "stopped") ||
    (base === "offline" && queue.connection === "network")
  );
}

function printerReasons(printer, t, lang) {
  const bases = reasonBases(printer);
  const seen = new Set();
  const findings = [];
  let reported = 0;
  for (const queue of printer.queues) {
    for (const keyword of liveReasons(printer, queue)) {
      const reason = describeReason(keyword, lang);
      if (reason.base === "none") {
        continue;
      }
      reported += 1;
      if (seen.has(reason.base) || isRepeated(reason.base, queue, bases)) {
        continue;
      }
      seen.add(reason.base);
      const severity = reason.severity === "error" ? "error" : "warning";
      findings.push(
        finding(
          "printer-reasons",
          severity === "error" ? "device" : "warnings",
          severity,
          queue.name,
          reason.title,
          t("check.reasons.detail", { keyword }),
          reason.recommendation,
          reason.command ? `${reason.command} ${queue.name}` : null,
          { steps: reason.steps, reportedAt: queue.reportedAt, code: keyword },
        ),
      );
    }
  }
  if (findings.length > 0 || reported > 0) {
    return findings;
  }
  return [ok("printer-reasons", "device", null, t("check.reasons.ok"))];
}

function supplyLevel(printer, t) {
  const emptyReported = reportsEmptyToner(printer);
  const findings = [];
  let repeated = 0;
  for (const supply of printer.supplies) {
    if (supply.level === null || supply.level > LOW_SUPPLY_LEVEL) {
      continue;
    }
    const empty = supply.level === 0;
    if (empty && emptyReported) {
      // The empty-toner reason says it, and the meter shows the level.
      repeated += 1;
      continue;
    }
    findings.push(
      finding(
        "supply-level",
        empty ? "device" : "warnings",
        empty ? "error" : "warning",
        null,
        t(empty ? "check.supply.empty.title" : "check.supply.low.title", { name: supply.name }),
        t("check.supply.detail", { level: supply.level }),
        t(empty ? "check.supply.empty.recommendation" : "check.supply.low.recommendation"),
        null,
        { reportedAt: supply.reportedAt },
      ),
    );
  }
  if (findings.length > 0 || repeated > 0) {
    return findings;
  }
  return [ok("supply-level", "device", null, t("check.supply.ok"))];
}

function jobCommands(queue, jobs, toCommand) {
  return jobs
    .slice(0, MAX_JOB_COMMANDS)
    .map((job) => toCommand(`${queue.name}-${job.id}`))
    .join("\n");
}

function shownNote(count, t) {
  return count > MAX_JOB_COMMANDS ? t("check.jobs.shownNote", { max: MAX_JOB_COMMANDS, count }) : "";
}

function heldFinding(queue, held, t) {
  const first = `${queue.name}-${held[0].id}`;
  const recommendation =
    held.length === 1
      ? t("check.jobs.held.recommendationSingle", { first })
      : t("check.jobs.held.recommendationMultiple", { queue: queue.name, first });
  return finding(
    "held-jobs",
    "jobs",
    "error",
    queue.name,
    t("check.jobs.held.title", { count: held.length }),
    t("check.jobs.held.detail", { note: shownNote(held.length, t) }),
    recommendation,
    jobCommands(queue, held, (id) => `lp -i ${id} -H resume`),
  );
}

function stuckFinding(queue, stuck, t) {
  return finding(
    "held-jobs",
    "jobs",
    "warning",
    queue.name,
    t("check.jobs.stuck.title", { count: stuck.length }),
    t("check.jobs.stuck.detail", { note: shownNote(stuck.length, t) }),
    t("check.jobs.stuck.recommendation"),
    jobCommands(queue, stuck, (id) => `cancel ${id}`),
  );
}

function heldJobs(printer, now, t) {
  return printer.queues.flatMap((queue) => {
    // Jobs are newest first, so the commands start with the newest job.
    const held = queue.jobs.filter((job) => job.state === "pending-held");
    const stuck = queue.jobs.filter(
      (job) =>
        (job.state === "pending" || job.state === "processing") &&
        job.createdAt instanceof Date &&
        now - job.createdAt > STUCK_AFTER_MS,
    );
    const findings = [];
    if (held.length > 0) {
      findings.push(heldFinding(queue, held, t));
    }
    if (stuck.length > 0) {
      findings.push(stuckFinding(queue, stuck, t));
    }
    return findings.length > 0 ? findings : [ok("held-jobs", "jobs", queue.name, t("check.jobs.ok"))];
  });
}

function recentErrors(printer, log, now, t) {
  if (log === null) {
    return [];
  }
  return printer.queues.map((queue) => {
    const ids = new Set(queue.jobs.map((job) => job.id));
    const entries = log
      .filter(
        (entry) =>
          entry.level === "E" && ids.has(entry.jobId) && now - entry.time >= 0 && now - entry.time <= RECENT_ERRORS_MS,
      )
      .sort((a, b) => b.time - a.time);
    if (entries.length === 0) {
      return ok("recent-errors", "jobs", queue.name, t("check.log.ok"));
    }
    return finding(
      "recent-errors",
      "jobs",
      "warning",
      queue.name,
      t("check.log.title"),
      entries[0].message,
      t("check.log.recommendation"),
      null,
      { loggedAt: entries[0].time },
    );
  });
}

/** CUPS keeps the reasons and levels from the last job, so an old report may no longer be true. */
function staleStatus(printer, now, t) {
  const times = printer.queues.map((queue) => queue.reportedAt).filter((time) => time instanceof Date);
  if (times.length === 0) {
    return [];
  }
  const newest = new Date(Math.max(...times.map((time) => time.getTime())));
  if (now - newest <= STALE_AFTER_MS) {
    return [];
  }
  return [
    finding(
      "stale-status",
      "warnings",
      "warning",
      null,
      t("check.stale.title", { date: formatDate(newest) }),
      t("check.stale.detail"),
      t("check.stale.recommendation"),
      null,
      { reportedAt: newest },
    ),
  ];
}

/** Every check of one Printer; titles, details and recommendations are in `lang`. */
function runChecks(printer, log, now, lang = DEFAULT_LANGUAGE) {
  const t = translator(lang);
  return [
    ...usbConnection(printer, t),
    ...networkReachable(printer, t),
    ...queueState(printer, t),
    ...printerReasons(printer, t, lang),
    ...supplyLevel(printer, t),
    ...heldJobs(printer, now, t),
    ...recentErrors(printer, log, now, t),
    ...staleStatus(printer, now, t),
  ];
}

module.exports = { runChecks, finding, ok };
