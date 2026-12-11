"use strict";

/** A desktop app is not a web page: Tab does not move between controls. */
function disableTabNavigation() {
  document.addEventListener("keydown", (event) => {
    if (event.key === "Tab") {
      event.preventDefault();
    }
  });
}

const DEVICE_PREFIX = "device/";
const t = (key, params) => window.I18n.t(key, params);

/** Last diagnosis shown, `null` before the first one and after a failed one; `loaded` once one has finished. */
const view = { result: null, loaded: false };

/** A hash like `#/device/<id>` as a route: `{ page, deviceId }`. */
function currentRoute() {
  const route = location.hash.replace(/^#\/?/, "");
  if (route === "settings") {
    return { page: "settings", deviceId: null };
  }
  if (route.startsWith(DEVICE_PREFIX)) {
    return { page: "device", deviceId: decodeURIComponent(route.slice(DEVICE_PREFIX.length)) };
  }
  return { page: "home", deviceId: null };
}

const deviceHref = (device) => `#/device/${encodeURIComponent(device.id)}`;

/** The color of a device's dot: its Verdict, gray for a scanner whose connection is unknown. */
function deviceStatus(device) {
  return device.verdict?.severity ?? "none";
}

function buildTabs() {
  const devices = view.result?.devices ?? [];
  return [
    { id: "overview", label: t("tabs.overview"), href: "#/" },
    ...devices.map((device) => ({
      id: device.id,
      label: device.name,
      status: deviceStatus(device),
      kind: device.kind,
      href: deviceHref(device),
    })),
  ];
}

// Devices whose checks the user collapsed; kept for the session, across refreshes.
const checksClosed = new Set();

/** `toggle` does not bubble, so it is caught on the way down. */
function handleChecksToggle(event) {
  const details = event.target;
  if (!(details instanceof HTMLDetailsElement) || !details.matches(".checks")) {
    return;
  }
  // The device comes from the element itself: a late toggle must not land on the tab shown now.
  const { deviceId } = details.dataset;
  if (!deviceId) {
    return;
  }
  if (details.open) {
    checksClosed.delete(deviceId);
  } else {
    checksClosed.add(deviceId);
  }
}

function renderDevicePage(device) {
  const container = document.getElementById("page-device");
  if (!device) {
    container.replaceChildren();
    return;
  }
  // Read the live state, so a click whose `toggle` event is still on its way is not lost.
  for (const checks of container.querySelectorAll("details.checks")) {
    const { deviceId } = checks.dataset;
    if (checks.open) {
      checksClosed.delete(deviceId);
    } else {
      checksClosed.add(deviceId);
    }
  }
  const open = new Set([...container.querySelectorAll("details.queue[open]")].map((node) => node.dataset.queue));
  // Notes are kept as results and worded at render time, so they follow a language switch.
  const notes = new Map([...testPageUi.results].map(([queue, result]) => [queue, testPageNote(queue, result)]));
  const ui = { notes, busy: testPageUi.busy, checksClosed: checksClosed.has(device.id) };
  const scan = {
    busy: scanUi.busy.get(device.id) ?? null,
    note: scanNote(scanUi.results.get(device.id)),
    checksClosed: ui.checksClosed,
  };
  const card = device.kind === "printer" ? View.renderPrinter(device, open, ui) : View.renderScanner(device, scan);
  container.replaceChildren(card);
}

function render() {
  const route = currentRoute();
  const device = view.result?.devices.find((item) => item.id === route.deviceId) ?? null;
  if (route.page === "device" && !device && view.loaded) {
    // An unknown device, or one that disappeared between refreshes: back to the Overview.
    location.replace("#/");
    return;
  }
  for (const page of document.querySelectorAll("[data-page]")) {
    page.hidden = page.dataset.page !== route.page;
  }
  for (const link of document.querySelectorAll("[data-route]")) {
    link.classList.toggle("is-active", link.dataset.route === route.page);
    if (link.dataset.route === route.page) {
      link.setAttribute("aria-current", "page");
    } else {
      link.removeAttribute("aria-current");
    }
  }
  const activeId = route.page === "device" ? route.deviceId : route.page === "home" ? "overview" : null;
  Tabs.render(document.getElementById("tabs"), buildTabs(), activeId);
  // Outside a device page nothing of the last device stays in the DOM.
  renderDevicePage(route.page === "device" ? device : null);
  if (route.page === "settings") {
    renderLocations();
  }
}

function locationRow({ path, display }) {
  const item = document.createElement("li");
  item.className = "location";
  const label = document.createElement("span");
  label.className = "location-path";
  label.textContent = display;
  label.title = display;
  const button = document.createElement("button");
  button.className = "button";
  button.type = "button";
  button.textContent = t("settings.showInFinder");
  button.addEventListener("click", () => window.app.revealLocation(path));
  item.append(label, button);
  return item;
}

async function renderLocations() {
  const list = document.getElementById("locations");
  const rows = (await window.app.locations()).map(locationRow);
  list.replaceChildren(...rows);
}

let appInfo = null;

function renderBuild() {
  if (appInfo) {
    document.getElementById("about-build").textContent = appInfo.build ?? t("common.unknown");
  }
}

async function renderInfo() {
  const info = await window.app.info();
  appInfo = info;
  // The version always carries the `v` prefix, in the top bar and in About.
  const version = `v${info.version}`;
  document.getElementById("app-version").textContent = version;
  document.getElementById("about-version").textContent = version;
  renderBuild();
  const login = document.getElementById("launch-at-login");
  login.checked = info.launchAtLogin;
  login.disabled = !info.canLaunchAtLogin;
  document.getElementById("launch-at-login-note").hidden = info.canLaunchAtLogin;
  login.addEventListener("change", async () => {
    const wanted = login.checked;
    try {
      // The box shows what the system answered, not what was clicked.
      login.checked = await window.app.setLaunchAtLogin(wanted);
    } catch {
      login.checked = !wanted;
    }
  });
  const button = document.getElementById("uninstall");
  button.disabled = !info.canUninstall;
  document.getElementById("uninstall-note").hidden = info.canUninstall;
  button.addEventListener("click", () => window.app.uninstall());
}

let refreshing = false;
let refreshQueued = false;
// Per queue: the last test page result (shown as a note under the printer header) and whether a test page is printing.
const testPageUi = { results: new Map(), busy: new Set() };

/** The note for a test page result as `{ kind, text }`; `error` for failures, `info` otherwise. */
function testPageNote(queue, result) {
  if (result.status === "error") {
    // Failures of our own get a translated wording; what lp or the system said stays as it was.
    const known = ["noQueue", "noJobId", "lpSilent"].includes(result.code);
    const message = known ? t(`testPage.failure.${result.code}`) : result.message;
    return { kind: "error", text: t("testPage.error", { message }) };
  }
  if (result.state === "completed") {
    return { kind: "info", text: t("testPage.paperNote") };
  }
  if (result.state === "timed-out") {
    // The job stays in the queue, so the way to take it back out is part of the note.
    return { kind: "error", text: t("testPage.timedOut"), command: `cancel ${queue}-${result.jobId}` };
  }
  return { kind: "error", text: t("testPage.ended", { state: View.stateLabel(result.state) }) };
}

// Per scanner: the kind of scan running on it and the outcome of the last one.
const scanUi = { busy: new Map(), results: new Map() };
const SCAN_FAILURES = ["notFound", "timeout", "disconnected", "noHelper", "helper", "notScanner"];

/** The note for a scan result as `{ kind, text, path }`, `null` without a result. */
function scanNote(result) {
  if (!result) {
    return null;
  }
  if (result.status === "done") {
    return { kind: "info", text: t("scan.saved", { path: result.path }), path: result.path };
  }
  // Failures of our own get a translated wording; what the system said stays as it was.
  const message = SCAN_FAILURES.includes(result.code) ? t(`scan.failure.${result.code}`) : result.message;
  return { kind: "error", text: t("scan.error", { message }) };
}

function renderRefreshLabel() {
  document.getElementById("refresh-label").textContent = t(refreshing ? "home.refreshing" : "home.refresh");
}

/** How often the window looks at the devices on its own, e.g. to notice an unplugged cable. */
const AUTO_REFRESH_MS = 5000;
// The last diagnosis without its time: an automatic check that finds the same leaves the page alone.
let lastSignature = null;
const signatureOf = (result) => JSON.stringify({ ...result, checkedAt: null });

/**
 * Runs the diagnosis and draws it. A `silent` pass is the automatic one: the Refresh button stays
 * as it is, and when nothing changed only the "Checked" time moves, so nothing under the pointer
 * (a tooltip, an open list, a "Copied" label) is rebuilt every few seconds.
 */
async function refresh({ silent = false } = {}) {
  if (refreshing) {
    // Ask for one more pass, so a caller that needs fresh data is never answered with older data.
    refreshQueued = refreshQueued || !silent;
    return;
  }
  refreshing = true;
  let changed = true;
  const button = document.getElementById("refresh");
  if (!silent) {
    renderRefreshLabel();
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
  }
  const checked = document.getElementById("checked");
  const list = document.getElementById("devices");
  const verdict = document.getElementById("verdict");
  try {
    const result = await window.app.diagnose(window.I18n.lang, { fresh: !silent });
    const signature = signatureOf(result);
    changed = !silent || signature !== lastSignature;
    lastSignature = signature;
    view.result = result;
    checked.textContent = t("home.checked", { date: View.formatDate(result.checkedAt) });
    checked.dataset.checkedAt = result.checkedAt;
    if (!changed) {
      return;
    }
    // A problem of one device is told on its own tab (its row here carries the status tag), so
    // the Overview banner only shows what no device owns, like "No printers are set up".
    if (result.verdict.severity === "ok" || result.verdict.deviceId) {
      verdict.replaceChildren();
      delete verdict.dataset.severity;
    } else {
      View.renderVerdict(verdict, result.verdict);
    }
    list.replaceChildren(...result.devices.map((device) => View.renderDeviceRow(device, deviceHref(device))));
  } catch {
    // Never leave an older diagnosis on screen next to the error.
    changed = true;
    lastSignature = null;
    view.result = null;
    list.replaceChildren();
    checked.textContent = "";
    delete checked.dataset.checkedAt;
    View.renderVerdict(verdict, { severity: "error", text: t("home.failed") });
  } finally {
    view.loaded = true;
    if (changed) {
      render();
    }
    refreshing = false;
    renderRefreshLabel();
    button.disabled = false;
    button.removeAttribute("aria-busy");
    if (refreshQueued) {
      refreshQueued = false;
      refresh();
    }
  }
}

/**
 * The automatic check: only while the window can be seen (an app left in the menu bar asks the
 * system nothing) and while no test page or scan is running, since those refresh when they end.
 */
function autoRefresh() {
  if (document.hidden || testPageUi.busy.size > 0 || scanUi.busy.size > 0) {
    return;
  }
  refresh({ silent: true });
}

async function printTestPage(queue) {
  if (testPageUi.busy.has(queue)) {
    return;
  }
  testPageUi.busy.add(queue);
  for (const button of document.querySelectorAll(".test-page-button")) {
    if (button.dataset.queue === queue) {
      button.querySelector(".button-label").textContent = t("testPage.printing");
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
    }
  }
  try {
    const result = await window.app.printTestPage(queue);
    if (result.status !== "canceled") {
      testPageUi.results.set(queue, result);
    }
  } catch (error) {
    testPageUi.results.set(queue, { status: "error", code: null, message: error.message });
  } finally {
    testPageUi.busy.delete(queue);
    // The printer reports fresh codes while it prints, so look again.
    await refresh();
  }
}

function handleTestPageClick(event) {
  const button = event.target.closest(".test-page-button");
  if (button) {
    printTestPage(button.dataset.queue);
  }
}

async function scan(deviceId, kind) {
  if (scanUi.busy.has(deviceId)) {
    return;
  }
  scanUi.busy.set(deviceId, kind);
  scanUi.results.delete(deviceId);
  render();
  try {
    const result = await window.app.scan(deviceId, kind);
    if (result.status !== "canceled") {
      scanUi.results.set(deviceId, result);
    }
  } catch (error) {
    scanUi.results.set(deviceId, { status: "error", code: null, message: error.message });
  } finally {
    scanUi.busy.delete(deviceId);
    render();
  }
}

function handleScanClick(event) {
  const button = event.target.closest(".scan-button");
  const reveal = event.target.closest(".scan-reveal");
  if (button) {
    scan(button.dataset.device, button.dataset.kind);
  } else if (reveal) {
    window.app.revealScan(reveal.dataset.path);
  }
}

function handleLanguageClick(event) {
  const option = event.target.closest(".language-option");
  if (option) {
    window.I18n.setLanguage(option.dataset.lang);
  }
}

/** After a language switch: every text drawn in code again, and a diagnosis in the new language. */
function handleLanguageChange() {
  renderRefreshLabel();
  renderBuild();
  render();
  refresh();
}

/** Texts first, so nothing is drawn in the wrong language, then the first diagnosis. */
async function start() {
  disableTabNavigation();
  await window.I18n.init();
  document.addEventListener("click", handleTestPageClick);
  document.addEventListener("click", handleScanClick);
  document.addEventListener("click", handleLanguageClick);
  document.addEventListener("toggle", handleChecksToggle, true);
  document.addEventListener("i18n:change", handleLanguageChange);
  const refreshButton = document.getElementById("refresh");
  // The pictogram turns while the button is busy (styles.css).
  refreshButton.prepend(window.Icons.create("refresh-cw", "button-icon button-icon-spin"));
  refreshButton.addEventListener("click", () => refresh());
  // Coming back to the window is not a request: look quietly and redraw only what changed.
  window.addEventListener("focus", () => refresh({ silent: true }));
  setInterval(autoRefresh, AUTO_REFRESH_MS);
  window.addEventListener("hashchange", render);
  render();
  renderInfo();
  refresh();
}

start();
