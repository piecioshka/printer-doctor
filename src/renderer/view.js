"use strict";

// Rendering helpers for the home view. Everything is built through DOM APIs and
// `textContent`, so no text from the system is ever parsed as HTML.
(() => {
  const t = (key, params) => window.I18n.t(key, params);
  const CONNECTIONS = { usb: "connection.usb", network: "connection.network", other: "connection.other" };
  // The model keeps every job for the checks; the table shows only the newest ones.
  const SHOWN_JOBS = 20;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) {
      node.className = className;
    }
    if (text !== undefined) {
      node.textContent = text;
    }
    return node;
  }

  /** The device page title: the kind pictogram, then the name. */
  function deviceTitle(kind, name) {
    const title = el("h2", "printer-name");
    title.append(window.Icons.createDeviceIcon(kind), name);
    return title;
  }

  /** A failure is an alert with an error icon; the paper reminder stays a muted info line. */
  function renderTestPageNote({ kind, text, command }) {
    const isError = kind === "error";
    const note = el("p", isError ? "test-page-note is-error" : "test-page-note is-info muted");
    if (isError) {
      note.setAttribute("role", "alert");
    }
    note.append(
      window.Icons.create(kind === "error" ? "circle-alert" : "info", "test-page-note-icon"),
      el("span", "test-page-note-text", text),
    );
    if (!command) {
      return note;
    }
    const wrap = el("div", "test-page-note-wrap");
    wrap.append(note, commandRow(command));
    return wrap;
  }

  const pad = (number) => String(number).padStart(2, "0");

  /** `YYYY-MM-DD HH:mm`, local time, 24 h. */
  function formatDate(iso) {
    if (!iso) {
      return t("common.unknown");
    }
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) {
      return t("common.unknown");
    }
    const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    return `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function renderBadge(node, verdict) {
    node.dataset.severity = verdict.severity;
    node.textContent = verdict.text;
  }

  /** "Reported ..." for what the printer said, "Logged ..." for what the CUPS log recorded. */
  function timeLine(className, item) {
    const parts = [];
    if (item.reportedAt) {
      parts.push(t("view.reported", { date: formatDate(item.reportedAt) }));
    }
    if (item.loggedAt) {
      parts.push(t("view.logged", { date: formatDate(item.loggedAt) }));
    }
    return parts.length > 0 ? el("div", `${className} muted`, parts.join(", ")) : null;
  }

  /** A translated name for an IPP state keyword; unknown keywords stay as the system wrote them. */
  function stateLabel(state) {
    const key = `ipp.state.${state}`;
    const label = t(key);
    return label === key ? state : label;
  }

  /** A table cell showing a state in the user's language, with the raw keyword in `title`. */
  function stateCell(state) {
    const cell = el("td", "", stateLabel(state));
    cell.title = state;
    return cell;
  }

  function commandRow(command) {
    const row = el("div", "command");
    row.append(el("code", "command-text", command), copyButton(command));
    return row;
  }

  /** The banner: the Verdict with its Recommendation, numbered steps, command and time. */
  function renderVerdict(node, verdict) {
    node.dataset.severity = verdict.severity;
    const children = [el("div", "verdict-text", verdict.text)];
    if (verdict.detail) {
      children.push(el("div", "verdict-detail muted", verdict.detail));
    }
    if (verdict.recommendation) {
      children.push(el("div", "verdict-recommendation", verdict.recommendation));
    }
    if (Array.isArray(verdict.steps) && verdict.steps.length > 0) {
      const steps = el("ol", "verdict-steps");
      steps.append(...verdict.steps.map((step) => el("li", "", step)));
      children.push(steps);
    }
    if (verdict.command) {
      children.push(commandRow(verdict.command));
    }
    const time = timeLine("verdict-time", verdict);
    if (time) {
      children.push(time);
    }
    node.replaceChildren(...children);
  }

  /** The Verdict banner of a device page; `null` when the device is fine or has no Verdict. */
  function deviceVerdict(verdict) {
    if (!verdict || verdict.severity === "ok") {
      return null;
    }
    const banner = el("div", "verdict device-verdict");
    banner.setAttribute("role", "status");
    renderVerdict(banner, verdict);
    return banner;
  }

  function renderSupply(supply) {
    const row = el("li", "supply");
    row.append(el("span", "supply-name", supply.name));
    let meter;
    if (supply.level === null) {
      meter = el("span", "meter meter-unknown");
    } else {
      meter = el("meter", "meter");
      meter.min = 0;
      meter.max = 100;
      meter.value = Math.min(100, Math.max(0, supply.level));
      meter.setAttribute("aria-label", supply.name);
      meter.dataset.level = supply.level <= 0 ? "empty" : supply.level <= 10 ? "low" : "ok";
    }
    row.append(meter, el("span", "supply-level", supply.level === null ? t("common.unknown") : `${supply.level}%`));
    row.append(timeLine("supply-time", supply) ?? el("span", "supply-time"));
    return row;
  }

  function copyButton(command) {
    const button = el("button", "button", t("view.copy"));
    button.type = "button";
    button.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(command);
        button.textContent = t("view.copied");
      } catch {
        button.textContent = t("view.copyFailed");
      }
      setTimeout(() => {
        button.textContent = t("view.copy");
      }, 1500);
    });
    return button;
  }

  /** Idle label "Print test page", working label "Printing test page…" (disabled, aria-busy). */
  function testPageButton(queue, busy, blocked) {
    const button = el("button", "button button-with-icon test-page-button");
    button.type = "button";
    button.append(
      window.Icons.create("printer", "button-icon"),
      el("span", "button-label", t(busy ? "testPage.printing" : "testPage.print")),
    );
    if (queue) {
      button.dataset.queue = queue;
    } else {
      button.disabled = true;
      button.title = t(`testPage.blocked.${blocked}`);
    }
    if (busy) {
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
    }
    return button;
  }

  /** One compact row: date, title, recommendation (with the command under it), raw code. */
  function renderFinding(finding) {
    const item = el("li", "finding");
    item.dataset.severity = finding.severity;
    if (finding.detail) {
      item.title = finding.detail;
    }
    const at = finding.reportedAt || finding.loggedAt;
    const date = el("span", "finding-date muted", at ? formatDate(at) : "");
    if (at) {
      date.title = t(finding.reportedAt ? "view.reportedTitle" : "view.loggedTitle");
    }
    const body = el("div", "finding-recommendation");
    if (finding.recommendation) {
      body.append(el("div", "finding-advice", finding.recommendation));
    }
    // The raw printer code already says what `detail` repeats, so only uncoded Findings show it.
    if (finding.detail && !finding.code) {
      body.append(el("div", "finding-detail muted", finding.detail));
    }
    if (finding.command) {
      body.append(commandRow(finding.command));
    }
    const code = el("code", "finding-code muted", finding.code || "");
    if (finding.code) {
      code.title = finding.code;
    }
    item.append(date, el("span", "finding-title", finding.title), body, code);
    return item;
  }

  const SEVERITY_RANK = { error: 0, warning: 1, ok: 2 };

  /**
   * All checks of a printer in one collapsible section: errors, then warnings, then what passed, as
   * rows of one grid. The summary counts them and takes the color of the worst severity. Open
   * unless `ui.checksClosed`.
   */
  function renderFindings(findings, ui) {
    const wrap = el("div", "findings");
    if (findings.length === 0) {
      return wrap;
    }
    // The sort is stable, so the order within a severity is the diagnosis order.
    const sorted = [...findings].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
    const problems = sorted.filter((finding) => finding.severity !== "ok").length;
    const details = el("details", "checks");
    details.dataset.severity = sorted[0].severity;
    details.dataset.deviceId = ui.deviceId;
    details.open = !ui.checksClosed;
    const summary = el(
      "summary",
      "checks-summary",
      t("view.checks.summary", { passed: sorted.length - problems, total: sorted.length }),
    );
    const list = el("ul", "finding-list checks-list");
    list.append(...sorted.map((finding) => renderFinding(finding)));
    details.append(summary, list);
    wrap.append(details);
    return wrap;
  }

  /** The color of a job state: done green, failed red, waiting on the user amber, canceled gray. */
  const JOB_TONES = new Map([
    ["completed", "ok"],
    ["aborted", "error"],
    ["pending-held", "warning"],
    ["processing-stopped", "warning"],
    ["canceled", "muted"],
  ]);

  function jobStateCell(state) {
    const cell = stateCell(state);
    cell.className = "job-state";
    const tone = JOB_TONES.get(state);
    if (tone) {
      cell.dataset.tone = tone;
    }
    return cell;
  }

  function renderJobs(jobs) {
    if (jobs.length === 0) {
      return el("p", "muted", t("view.noJobs"));
    }
    const table = el("table", "jobs");
    const head = el("tr");
    for (const label of ["view.job", "view.state", "view.pages", "view.created"]) {
      head.append(el("th", "", t(label)));
    }
    const thead = el("thead");
    thead.append(head);
    table.append(thead);
    const body = el("tbody");
    for (const job of jobs.slice(0, SHOWN_JOBS)) {
      const row = el("tr");
      row.append(
        el("td", "", job.name || `#${job.id}`),
        jobStateCell(job.state),
        el("td", "", job.pagesPrinted === null ? t("common.unknown") : String(job.pagesPrinted)),
        el("td", "", formatDate(job.createdAt)),
      );
      body.append(row);
    }
    table.append(body);
    return table;
  }

  function renderQueue(queue, open) {
    const details = el("details", "queue");
    details.dataset.queue = queue.name;
    details.open = open;
    const connection = t(CONNECTIONS[queue.connection] ?? CONNECTIONS.other);
    details.append(
      el("summary", "queue-summary", t("view.queue", { name: queue.name, connection })),
      renderJobs(queue.jobs),
    );
    return details;
  }

  /**
   * `ui.notes` maps a queue to the note under the header, `ui.busy` is the set of queues printing a
   * test page, `ui.checksClosed` collapses the checks.
   */
  function renderPrinter(printer, openQueues, { notes = new Map(), busy = new Set(), checksClosed = false } = {}) {
    const queue = printer.testQueue ?? null;
    const ui = { queue, busy, checksClosed, deviceId: printer.id };
    const card = el("section", "printer");
    const head = el("div", "printer-head");
    head.append(deviceTitle("printer", printer.name));
    if (printer.serial) {
      head.append(el("span", "muted device-serial", printer.serial));
    }
    const verdict = el("span", "badge");
    renderBadge(verdict, printer.verdict);
    head.append(verdict);
    head.append(testPageButton(queue, busy.has(queue), printer.testBlocked));
    card.append(head);
    const banner = deviceVerdict(printer.verdict);
    if (banner) {
      card.append(banner);
    }
    if (!queue) {
      card.append(el("p", "test-page-blocked muted", t(`testPage.blocked.${printer.testBlocked}`)));
    } else if (notes.has(queue)) {
      card.append(renderTestPageNote(notes.get(queue)));
    }
    if (printer.supplies.length > 0) {
      const list = el("ul", "supplies");
      list.append(...printer.supplies.map(renderSupply));
      card.append(list);
    }
    card.append(renderFindings(printer.findings, ui));
    for (const queue of printer.queues) {
      card.append(renderQueue(queue, openQueues.has(queue.name)));
    }
    return card;
  }

  const USB_STATES = new Map([
    [true, "usb.connected"],
    [false, "usb.notSeen"],
    [null, "common.unknown"],
  ]);

  const SCAN_KINDS = ["document", "photo"];
  const SCAN_ICONS = { document: "file-text", photo: "image" };

  /**
   * Idle label "Scan document", working label "Scanning document…" (aria-busy). While one scan
   * runs both buttons are disabled: the scanner has one glass.
   */
  function scanButton(scanner, kind, busyKind) {
    const busy = busyKind === kind;
    const button = el("button", "button button-with-icon scan-button");
    button.type = "button";
    button.append(
      window.Icons.create(SCAN_ICONS[kind], "button-icon"),
      el("span", "button-label", t(busy ? `scan.${kind}.busy` : `scan.${kind}`)),
    );
    button.dataset.device = scanner.id;
    button.dataset.kind = kind;
    if (scanner.usbConnected === false) {
      button.disabled = true;
      button.title = t("scan.blocked.usb");
    }
    if (busyKind) {
      button.disabled = true;
    }
    if (busy) {
      button.setAttribute("aria-busy", "true");
    }
    return button;
  }

  /** The outcome of the last scan: where the file went, with "Show in Finder", or why it failed. */
  function renderScanNote({ kind, text, path }) {
    const note = renderTestPageNote({ kind, text });
    note.classList.add("scan-note");
    if (path) {
      const button = el("button", "button scan-reveal", t("settings.showInFinder"));
      button.type = "button";
      button.dataset.path = path;
      note.append(button);
    }
    return note;
  }

  /**
   * A device page for a scanner: the scan buttons, its checks, its connection, queue and glass.
   * `ui.busy` is the kind of scan running on it, `ui.note` the outcome of the last one,
   * `ui.checksClosed` collapses the checks.
   */
  function renderScanner(scanner, { busy = null, note = null, checksClosed = false } = {}) {
    const card = el("section", "scanner");
    const head = el("div", "printer-head");
    const actions = el("div", "scan-actions");
    actions.append(...SCAN_KINDS.map((kind) => scanButton(scanner, kind, busy)));
    head.append(deviceTitle("scanner", scanner.name));
    if (scanner.serial) {
      head.append(el("span", "muted device-serial", scanner.serial));
    }
    if (scanner.verdict) {
      const badge = el("span", "badge");
      renderBadge(badge, scanner.verdict);
      head.append(badge);
    }
    head.append(actions);
    card.append(head);
    // A scanner off USB says so in its banner; the disabled buttons repeat it in their tooltip.
    const banner = deviceVerdict(scanner.verdict);
    if (banner) {
      card.append(banner);
    }
    if (note) {
      card.append(renderScanNote(note));
    }
    card.append(renderFindings(scanner.findings ?? [], { checksClosed, deviceId: scanner.id }));
    const info = el("dl", "about scanner-about");
    const queue = scanner.queues[0];
    // The queue name and its state are what the system reports, so they are never translated.
    const rows = [[t("connection.usb"), t(USB_STATES.get(scanner.usbConnected ?? null))]];
    if (queue) {
      rows.push([t("view.queueLabel"), queue.name], [t("view.state"), stateLabel(queue.state)]);
    }
    const { widthMm, heightMm, maxDpi } = scanner.capabilities ?? {};
    if (widthMm && heightMm) {
      rows.push([t("scanner.area"), t("scanner.area.value", { width: widthMm, height: heightMm })]);
    }
    if (maxDpi) {
      rows.push([t("scanner.resolution"), t("scanner.resolution.value", { dpi: maxDpi })]);
    }
    for (const [label, value] of rows) {
      info.append(el("dt", "about-label", label), el("dd", "about-value", value));
    }
    card.append(info);
    return card;
  }

  /** One row of the Overview list: a status dot, the name and a short state, linking to the device tab. */
  function renderDeviceRow(device, href) {
    const row = el("li", "device-row-item");
    const link = el("a", "device-row");
    link.href = href;
    const status = device.verdict?.severity ?? "none";
    const dot = el("span", `tab-dot tab-dot-${status}`);
    dot.setAttribute("aria-hidden", "true");
    // The same tag as on the device page; a scanner whose connection is unknown gets a plain one.
    const summary = el("span", "badge device-row-summary");
    if (device.verdict) {
      renderBadge(summary, device.verdict);
    } else {
      summary.textContent = t("device.scanner");
    }
    link.append(dot, window.Icons.createDeviceIcon(device.kind), el("span", "device-row-name", device.name), summary);
    row.append(link);
    return row;
  }

  window.View = { stateLabel, formatDate, renderVerdict, renderPrinter, renderScanner, renderDeviceRow };
})();
