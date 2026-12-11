# Contributing

## Requirements

- macOS
- Node.js from `.nvmrc`
- Swift from the Xcode Command Line Tools (`xcode-select --install`), to compile the scan helper

## Setup

```bash
npm install
npm run dev
```

Launch the app from scripts with `env -u ELECTRON_RUN_AS_NODE`: a terminal inside an Electron-based editor (VS Code) passes it on and the app exits at once.

## Scripts

| Command                | What it does                                                                                                                                                                     |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm start`            | Runs the app from source                                                                                                                                                         |
| `npm run build:helper` | Compiles `native/scan-helper.swift` into `native/build/scan-helper` (universal, ad hoc signed) when the source is newer; runs before `start`, `dev`, `dist` and `install:app`    |
| `npm run dev`          | Runs the app with nodemon and restarts it when `index.js` or a file in `src/` changes                                                                                            |
| `npm run e2e`          | End-to-end tests with Playwright `_electron`, always headless, data in `tmp/e2e/`                                                                                                |
| `npm test`             | Unit tests with Vitest (`test/**/*.test.js`)                                                                                                                                     |
| `npm run ci`           | Everything the CI workflow runs: `format:check`, `test` and `e2e` (also the `pre-push` hook)                                                                                     |
| `npm run dist`         | Writes `src/build-info.json` (`predist`) and builds `*.dmg` and `*.zip` into `dist/`                                                                                             |
| `npm run install:app`  | Builds the app (`--dir`) and replaces `/Applications/Printer Doctor.app` (`NO_OPEN=1` skips launching it)                                                                        |
| `npm run screenshots`  | Regenerates `docs/screenshots/home.png` (Overview), `device.png` (Brother tab) and `scanner.png` (Canon tab) from the `demo` fixtures (headless, made-up devices)                |
| `npm run demo`         | Records `docs/demo.gif` and its poster `docs/demo-poster.png` from the `demo` fixtures (headless; draws the window frame and the cursor; needs ffmpeg); not part of `npm run ci` |
| `npm run format`       | Formats every file with Prettier                                                                                                                                                 |

## Project structure

| Path                                 | What it does                                                                                                                                                                                                       |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `index.js`                           | Electron entry point: app name, isolated data folder, window, tray and IPC                                                                                                                                         |
| `src/config.js`                      | App name, bundle id, test hooks and paths                                                                                                                                                                          |
| `src/features/window.feature.js`     | The window: hidden title bar, traffic lights centered in the 40 px top bar                                                                                                                                         |
| `src/features/tray.feature.js`       | Menu bar icon and its menu                                                                                                                                                                                         |
| `src/features/settings.feature.js`   | Settings in the main process: app info, locations, Show in Finder, Uninstall                                                                                                                                       |
| `src/system/collect.js`              | Collects the raw output of `lpstat`, `ipptool`, `ioreg` and the CUPS error log (read-only), or reads fixture files                                                                                                 |
| `src/system/scan.js`                 | Runs the scan helper with the preset of a scan kind (`document`, `photo`) and reads its outcome                                                                                                                    |
| `src/features/scan.feature.js`       | Scanning in the main process: the save dialog, the helper, Show in Finder for scanned files                                                                                                                        |
| `native/scan-helper.swift`           | The scan helper: a command line tool over ImageCaptureCore that scans the whole glass into one file                                                                                                                |
| `scripts/build-scan-helper.sh`       | Compiles the scan helper                                                                                                                                                                                           |
| `src/diagnosis/`                     | Parsers, the model, the checks, the reasons and the verdict                                                                                                                                                        |
| `src/helpers/app-info.helper.js`     | Pure helpers: bundle path, build info, the list of locations, the dated Trash folder                                                                                                                               |
| `src/helpers/notification.helper.js` | Native notifications                                                                                                                                                                                               |
| `src/preload.js`                     | Bridge to the renderer (`window.app`); only requires `electron` (renderer sandbox)                                                                                                                                 |
| `src/renderer/`                      | The page: top bar with the version and device tabs (`tabs.js`), Overview (`#/`), device (`#/device/<id>`) and Settings (`#/settings`) views, styles                                                                |
| `scripts/build-info.js`              | Writes the commit and its date to `src/build-info.json` for the packaged app                                                                                                                                       |
| `scripts/capture-fixtures.sh`        | Records anonymized fixtures of the current system into `test/fixtures/<scenario>/`                                                                                                                                 |
| `scripts/demo.js`                    | Records the README demo: frames from `capturePage()`, composed with the window frame, shadow and cursor in a hidden window, encoded with ffmpeg                                                                    |
| `scripts/screenshot.js`              | Takes the README screenshots                                                                                                                                                                                       |
| `scripts/install-app.sh`             | Builds and installs the app into `/Applications`                                                                                                                                                                   |
| `icons/`                             | App, menu bar (template, 16 px and `@2x`) and notification icons; `app-icon.svg` and `tray-icon.svg` are the sources, rendered with `rsvg-convert` (`src/renderer/app-icon.png` is the 64 px copy for the top bar) |
| `e2e/`                               | Playwright tests and the launch helper                                                                                                                                                                             |
| `electron-builder.json5`             | Packaging config (ad hoc signing)                                                                                                                                                                                  |

## Architecture

The diagnosis is a pipeline of small steps, each testable on its own:

1. **collect** (`src/system/collect.js`): runs `lpstat -v`, `ipptool`, `ioreg -p IOUSB` and reads the CUPS error log. Everything is read-only.
2. **parse** (`src/diagnosis/parse-*.js`): turns each raw output into plain data.
3. **model** (`src/diagnosis/model.js`): joins the parsed data into Printers, Queues, Jobs and Supplies (see `GLOSSARY.md`).
4. **checks** (`src/diagnosis/checks.js`): each Check asks one question about a Printer or a Queue and returns a Finding with a Recommendation.
5. **verdict** (`src/diagnosis/verdict.js`): picks the most severe Finding and turns it into the Verdict with its Recommendation; with more than one Printer the Verdict starts with the printer's name.

CUPS keeps the printer's reasons and supply levels from the last time it talked to the printer, usually the last job. The model keeps those times (`Queue.reportedAt`, `Supply.reportedAt`), the UI shows them, and the `stale-status` Check warns when they are more than an hour old. Some drivers (Brother over USB) refresh the levels only on the CUPS `ReportLevels` command, not while printing, and add toner reasons without ever removing them: when every Supply level is known and above 10%, the toner and supply reasons (and Brother's blank `com.brother.generic` warning next to them) are ignored as outdated. Scanners (`printer-type` with the scanner bit and without the multifunction bit) are not Printers: they are Devices with `kind: "scanner"` next to the printers (`kind: "printer"`), and they get their own checks (see Scanner diagnosis). A scanner's serial number comes from the USB device of the same model (its `ippusb` URI has none), so it is only known while the scanner is attached. A scanner gets a Verdict from its own Findings ("Ready to scan" when all passed; none when nothing is known about it), and never decides the top-level one. The top-level Verdict carries `deviceId`, the Printer it is about, or `null` when it is about the system ("No printers are set up"). Each printer also gets `testQueue` and `testBlocked` (`src/diagnosis/test-queue.js`): the first queue that can print (default queue first), or why none can.

## Tabs

`src/renderer/tabs.js` draws the tab strip in the top bar: Overview first (without a dot), then one tab per device (`#/device/<id>`), each with a status dot. Tabs that do not fit go behind a "»" menu and the active tab is always visible; the strip never scrolls. The Overview lists the devices as rows linking to their tabs. The Verdict banner (text, Recommendation, steps, command) is drawn on the tab of the device it is about; the Overview shows a banner only for a Verdict about the system and otherwise the status tag in each row. A scanner tab shows its status, the scan buttons, its checks, its connection, queue and glass. The device page has a "Print test page" action (`src/system/test-page.js`): after a native confirmation it prints a bundled one-page PDF with `lp`, follows the job with `ipptool` until it ends or 60 s pass, then, when `printer-commands` lists `ReportLevels`, sends that CUPS command (`src/system/report-levels.txt`, no paper) so the driver reports fresh levels, and refreshes the diagnosis. `run` and `sleep` are injected, so tests never touch a printer.

## Scanning

A scanner tab has two actions, "Scan document" (300 dpi PDF) and "Scan photo" (600 dpi JPEG); the presets are `SCAN_PRESETS` in `src/system/scan.js`. A click asks where to save the file with the native save dialog (Documents for a document, Pictures for a photo), then runs the scan helper and shows where the file went, with _Show in Finder_ (only for files scanned in this session).

The helper (`native/scan-helper.swift`) exists because macOS has no command line scanning tool: it uses ImageCaptureCore, the framework behind the system's own scanning, so it needs no driver and no permission. It finds the scanner by the UUID in the queue's `ippusb://<uuid>` URI (by name for other queues), scans the whole flatbed glass in color and prints one JSON object per line; the last one is `done` with the path or `error` with a `code` and a `message`. `scan-helper list` prints the scanners the system sees, `scan-helper probe` opens a session with one scanner and prints its glass size and resolutions without scanning. A packaged app carries it as `Contents/Resources/scan-helper` (`extraResources`), since a binary cannot run from `app.asar`. Systems other than macOS skip the build: fixture mode never runs the helper and pretends the page was saved.

## Scanner diagnosis

A scanner has three Checks (`src/diagnosis/scanner-checks.js`): `usb-connection` (the Mac sees it on USB), `scanner-listed` (the scanning service of the system lists it) and `scanner-answers` (it opens a session and describes its glass). The last two come from a probe (`src/system/scan-probe.js`, `scan-helper probe`), which the diagnosis feature puts into the Snapshot as `scanProbes` (scanner id to answer); a probe that says nothing gives no Finding. A successful probe also fills `capabilities` (glass in mm, highest dpi) shown on the tab.

Opening a session takes a few seconds, so the answer is cached per scanner: it is asked again on "Refresh devices" (the renderer passes `fresh`), the first time it is seen, 30 s after a failed probe, and after it comes back on USB. A scanner off USB is not asked, and nothing is asked while a scan runs, since the scan holds the scanner. In fixture mode the probe is answered from the optional `scan-probe.txt` of the scenario (the JSON line the helper would print); `scanner-busy` is `ready` with a scanner that refuses the session.

## Bundled files

Files the app ships and hands to `lp` or `ipptool` are listed once in `src/system/bundled-files.js` (`BUNDLED_FILES`, path parts from the repo root); a packaged app copies them out of `app.asar` before use. `test/bundled-files.test.js` checks that every entry exists and that the feature resolves only listed files. ipptool's own request files (like `get-printer-attributes.test`) are not bundled: pass them by bare name.

## Keyboard shortcuts

`src/renderer/shortcuts.js` keeps every shortcut in one `SHORTCUTS` list (labels are i18n keys); the `?` cheat sheet (a native `<dialog>`) is built from it, so a new shortcut is added there once. `⌘1`-`⌘9` select a tab, `?` opens the cheat sheet outside text fields. Settings (`⌘,`) is an accelerator of the application menu (`src/features/menu.feature.js`).

## Languages

English is the default and the system language is never consulted. Dictionaries are `src/i18n/en.js` and `src/i18n/pl.js` (flat key to text, `{name}` parameters, plural forms as `key.one`, `key.few`, `key.other`); `src/i18n/index.js` falls back from Polish to English and then to the key. The main process translates the diagnosis and menu; the window (`src/renderer/i18n.js`) gets the dictionary over IPC, falls back to the bundled English texts and stores the choice in `localStorage` (`printer-doctor:lang`). Static texts carry `data-i18n`, `data-i18n-aria-label` or `data-i18n-title`. Add every new text to both dictionaries.

## Fixtures

`PRINTER_DOCTOR_FIXTURES=<absolute dir>` makes the collector read files from that directory instead of running the system tools. Scenarios live in `test/fixtures/`: `toner-empty`, `demo` (`toner-empty` with made-up device models, for the README screenshots and demo), `healthy`, `ready` (`healthy` with the status reported just now), `unplugged`, `queue-stopped`, `held-job`, `no-printers`, `cups-down`, `scanner-busy` (`ready` with a scanner that refuses a session) and `many-devices` (15 printers, for the tab overflow). An optional `lpstat-v.error.txt` makes `lpstat` fail with its text as the error (`cups-down`).

- `lpstat-d.txt` holds the default destination (`lpstat -d`), which decides the default queue and the first printer.
- `after-test-page/` is an overlay: after the fixture test page "prints", its files replace the same-named files of the scenario, so the diagnosis shows fresh data.
- `@NOW@` in a fixture file is replaced with the current time when the file is read, so dates stay fresh (`src/system/collect.js`).

`scripts/capture-fixtures.sh <scenario>` records the current system into `test/fixtures/<scenario>/` and anonymizes it (serial numbers, host names, user names, home and repo paths and UUIDs). Check the result by hand before committing.

## Settings

The settings view ends with three sections, in this order: **Data** (every place the app keeps files, each with _Show in Finder_), **Uninstall** and **About** (version and build). App-specific settings go above them: **Startup** (the "Launch at login" checkbox) and **Language**, the only place the language is changed.

"Launch at login" adds the app to the system's login items (`app.setLoginItemSettings`) and the checkbox shows what the system answered. Like Uninstall it only works in the packaged app: a development run is Electron's own bundle, so the checkbox is disabled and the main process refuses. `APP_LOGIN_ITEM=stub` (tests) keeps the value in memory, so a test never registers a login item.

## Refreshing

The diagnosis runs at start, on "Refresh devices", when the window gets focus, after a test page and, on its own, every 5 s (`AUTO_REFRESH_MS` in `src/renderer/app.js`), so an unplugged cable shows up without a click. The focus and automatic passes are silent: the button does not change, and when the diagnosis is the same as the last one (compared without its time) only the "Checked" time moves and no node is rebuilt. It is skipped while the window is hidden (`document.hidden`, e.g. closed to the menu bar) and while a test page or a scan is running.

## Controls

A button (`.button`) is a filled box with a border, a slight shadow and a darker background on hover; an action on a device header also carries a pictogram (`.button-with-icon`, icons in `src/renderer/icons.js`). A status label (`.badge`) is a flat pill tinted with its severity color, without a border, so it is never mistaken for a button. Whatever can be clicked shows the hand cursor; a disabled control keeps the arrow. The pictogram of "Refresh devices" turns while the button is busy. The window itself never scrolls: only `.page` does, so the top bar keeps its width on every page.

Uninstall only works in the packaged app: a development run disables the button and the main process refuses. It asks with a native dialog (Cancel is the default), moves every location to the Trash in one dated folder and quits.

## Testing

`npm run e2e` launches the app with these environment variables set by `e2e/helpers.js`:

- `APP_HEADLESS=1`: the window is never shown (`show: false`, `backgroundThrottling: false`), no Dock icon and no menu bar icon.
- `PRINTER_DOCTOR_FIXTURES` (optional, set by `launch({ fixtures })`): reads a scenario from `test/fixtures/` instead of the real system.
- `APP_DATA_DIR`: an isolated `userData` in `tmp/e2e/`. With it, the Data list and Uninstall never touch the system locations of a real install (`~/Library/Preferences`, `Caches`, `Logs`).

CI runs `npm run ci` on `ubuntu-latest` under `xvfb-run`, and `.husky/pre-push` runs the same `npm run ci` locally.

## Releasing

Bump the version with `npm version <patch|minor|major>` and push the tag (`git push --follow-tags`). The `Release` workflow (`.github/workflows/release.yml`) builds the app on `macos-latest` for `arm64` and `x64`, ad hoc signed, and creates a GitHub release with the `.dmg` and `.zip` files and generated notes.
