<div align="center">

<img src="./icons/app-icon.png" alt="Printer Doctor icon" width="160" height="160">

# Printer Doctor 🖨️

**Finds out why your printer does not print.**

Checks the print queue, the printer connection and what the printer last reported to your Mac, and tells you what to fix.

<!-- prettier-ignore-start -->
[![github-ci](https://github.com/piecioshka/printer-doctor/actions/workflows/ci.yml/badge.svg)](https://github.com/piecioshka/printer-doctor/actions/workflows/ci.yml)
[![release](https://github.com/piecioshka/printer-doctor/actions/workflows/release.yml/badge.svg)](https://github.com/piecioshka/printer-doctor/actions/workflows/release.yml)
![version](https://img.shields.io/badge/version-1.0.0-orange.svg)
[![Platforms](https://img.shields.io/badge/platforms-macOS-lightgrey?logo=apple)](#requirements-)
[![Electron](https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white)](https://www.electronjs.org/)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](https://piecioshka.mit-license.org)
<!-- prettier-ignore-end -->

</div>

![Printer Doctor: find out why your printer stopped printing](docs/banner.png)

## Why Printer Doctor? 💡

**The printer just sits there and macOS says nothing useful.** The job disappears from the queue or hangs in it forever, a light blinks on the printer, and System Settings shows "Idle". Is it the toner, the cable, a stopped queue or a stuck job?

Printer Doctor reads everything your Mac already knows about the printer, puts the most serious problem in one sentence and lists the steps to fix it.

## How it works 🔍

1. **Open the app.** It checks every printer and scanner your Mac knows about, with no setup and no drivers to install.
2. **Read the verdict.** The Overview shows the status of every device; the tab of a device says what is wrong, from the most serious problem found, with the steps to fix it.
3. **Print a test page** when the status is old. The printer only reports its state while printing (Printer Doctor also asks it for the toner level afterwards), so one page refreshes the diagnosis.

## Features ✨

<!-- prettier-ignore-start -->
- 🩺 One-sentence verdict _(why the printer does not print, from the most serious problem found, with the steps to fix it)_
- 🗂️ A tab per printer and scanner _(plus Overview, each with a printer or scanner icon; tabs that do not fit go behind "»")_
- 🧰 Compact findings with a fix for each _(date first, the full printer codes, what to do and a command to copy when there is one)_
- ✅ Every check in one section _(open by default and collapsible, problems first, then what passed, each row tinted with its status)_
- 🔘 Buttons that look like buttons _(filled, with a pictogram and a hover state; status labels are flat tinted pills)_
- 🖨️ Print test page button in the printer header _(asks first, sends one page to a queue that can print, waits for the job and refreshes the diagnosis; a failure shows as an error with an icon)_
- 📠 Scan document and Scan photo buttons in the scanner header _(a 300 dpi PDF or a 600 dpi JPEG of the whole glass, saved where you choose, with Show in Finder)_
- 🪫 Toner level and printer warnings _(as last reported by the printer, with the date it reported them)_
- 📜 Last 20 jobs per queue _(state and pages actually printed, so a stuck or held job stands out)_
- 🔄 Notices changes on its own _(looks at the devices every 5 seconds while the window is open, so an unplugged cable shows up without a click)_
- 🔌 Connection checks _(a printer that is unplugged, off or stopped in the print queue)_
- 🔬 Scanner diagnosis _(is it on USB, does macOS offer it for scanning, does it answer; with the size of its glass and its highest resolution)_
- ⌨️ Keyboard shortcuts _(`⌘,` settings, `⌘1`-`⌘9` tabs, `?` cheat sheet)_
- 🚀 Launch at login _(a checkbox in Settings > Startup, off by default)_
- 🌍 English and Polish _(English by default, switch in Settings > Language)_
- 🖥️ Uses the full window width _(scanner tabs show the scan buttons, the checks and basic info)_
- 👀 Read-only _(it only looks at the system; the exceptions are the test page you confirm and the scans you start)_
- 🔒 Nothing leaves your Mac _(no telemetry, no accounts)_
- 🗑️ Uninstall from the settings _(moves the app and all its data to the Trash in one dated folder)_
- 🏷️ Version (`v1.0.0`) and build always visible _(top bar and About)_
<!-- prettier-ignore-end -->

## Demo 🎬

[![Printer Doctor demo: the Overview with the status of every device, the printer tab with the verdict and every check, the scanner tab and the switch to Polish in Settings](docs/demo-poster.png)](docs/demo.gif)

## Screenshots 📸

**See every device at a glance.** One row per printer and scanner, each with its status.

![Printer Doctor Overview: one row per printer and scanner with a status label, and a Refresh devices button](docs/screenshots/home.png)

**Get the verdict and every check.** Why the printer does not print and what to do, the toner level, findings with the printer codes, what passed, and a Print test page button.

![Printer Doctor printer tab: the verdict with the steps to fix it, toner level, findings with the printer codes and a Print test page button](docs/screenshots/device.png)

**Scan from the same window.** The scanner tab says whether the scanner is ready, shows every check and scans a document or a photo.

![Printer Doctor scanner tab: the serial number, a Ready to scan label, the Scan document and Scan photo buttons, and the checks that passed](docs/screenshots/scanner.png)

## Requirements 💻

- macOS 12 Monterey or later, on Apple Silicon or Intel

## Installation 📦

Download the `*.dmg` for your Mac (`arm64` for Apple Silicon, the one without an architecture for Intel) from the [latest release](https://github.com/piecioshka/printer-doctor/releases/latest), open it and drag **Printer Doctor** to Applications.

### Opening on macOS

The app is not notarized by Apple, so macOS blocks the first launch:

1. Open **Printer Doctor** from Applications, then close the warning.
2. Open **System Settings** > **Privacy & Security**, scroll down and click **Open Anyway** next to Printer Doctor.
3. Confirm with **Open**.

Or, from the Terminal:

```bash
xattr -dr com.apple.quarantine "/Applications/Printer Doctor.app"
```

macOS remembers the choice, so later launches start normally.

## Contributing 🛠️

Building from source, tests and releases are described in [CONTRIBUTING.md](CONTRIBUTING.md).

## License 📄

[The MIT License](https://piecioshka.mit-license.org) @ 2026
