// Scans one page from a flatbed scanner through ImageCaptureCore, the framework behind the
// system's own scanning. Prints one JSON object per line on stdout; the last one is the outcome.
//
//   scan-helper list [--wait <seconds>]
//   scan-helper probe [--uuid <uuid>] [--name <name>] [--timeout <seconds>]
//   scan-helper scan --out <file> --format <pdf|jpeg|png|tiff> --dpi <number>
//                    [--uuid <uuid>] [--name <name>] [--gray] [--timeout <seconds>]
//
// Exit codes: 0 done, 1 failed (the JSON line carries `code` and `message`), 2 bad usage.

import Foundation
import ImageCaptureCore

let formats = ["pdf": "com.adobe.pdf", "jpeg": "public.jpeg", "png": "public.png", "tiff": "public.tiff"]

func emit(_ object: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys]),
        let line = String(data: data, encoding: .utf8)
    else { return }
    print(line)
    fflush(stdout)
}

func fail(_ code: String, _ message: String) -> Never {
    emit(["event": "error", "code": code, "message": message])
    exit(1)
}

func usage() -> Never {
    let text = "usage: scan-helper list | probe | scan --out <file> --format <pdf|jpeg|png|tiff> --dpi <n>\n"
    FileHandle.standardError.write(Data(text.utf8))
    exit(2)
}

struct Options {
    var command = ""
    var out: URL?
    var format = "pdf"
    var dpi = 300
    var uuid: String?
    var name: String?
    var gray = false
    var timeout = 120.0
    var find = 10.0
    var wait = 3.0
}

func parseOptions(_ arguments: [String]) -> Options {
    var options = Options()
    var rest = arguments.dropFirst()
    guard let command = rest.popFirst(), ["list", "probe", "scan"].contains(command) else { usage() }
    options.command = command
    if command == "probe" {
        // A probe only asks the scanner to describe itself, so it gives up much sooner than a scan.
        options.timeout = 12.0
        options.find = 5.0
    }
    while let flag = rest.popFirst() {
        if flag == "--gray" {
            options.gray = true
            continue
        }
        guard let value = rest.popFirst() else { usage() }
        switch flag {
        case "--out": options.out = URL(fileURLWithPath: value)
        case "--format": options.format = value
        case "--dpi": options.dpi = Int(value) ?? 0
        case "--uuid": options.uuid = value
        case "--name": options.name = value
        case "--timeout": options.timeout = Double(value) ?? 0
        case "--wait": options.wait = Double(value) ?? 0
        default: usage()
        }
    }
    if command == "scan" && (options.out == nil || formats[options.format] == nil || options.dpi <= 0) {
        usage()
    }
    return options
}

final class Session: NSObject, ICDeviceBrowserDelegate, ICScannerDeviceDelegate {
    let options: Options
    let browser = ICDeviceBrowser()
    var scanner: ICScannerDevice?
    var seen: [[String: Any]] = []
    var scanned: URL?
    var started = false

    init(options: Options) {
        self.options = options
    }

    func start() {
        browser.delegate = self
        browser.browsedDeviceTypeMask = ICDeviceTypeMask(
            rawValue: ICDeviceTypeMask.scanner.rawValue | ICDeviceLocationTypeMask.local.rawValue
                | ICDeviceLocationTypeMask.shared.rawValue | ICDeviceLocationTypeMask.bonjour.rawValue)!
        browser.start()
    }

    func matches(_ device: ICDevice) -> Bool {
        if let uuid = options.uuid, let found = device.uuidString {
            return found.caseInsensitiveCompare(uuid) == .orderedSame
        }
        if let name = options.name {
            return device.name == name
        }
        return true
    }

    // MARK: ICDeviceBrowserDelegate

    func deviceBrowser(_ browser: ICDeviceBrowser, didAdd device: ICDevice, moreComing: Bool) {
        seen.append(["name": device.name ?? "", "uuid": device.uuidString ?? ""])
        guard options.command != "list", scanner == nil, let found = device as? ICScannerDevice, matches(found)
        else { return }
        scanner = found
        found.delegate = self
        emit(["event": "found", "name": found.name ?? ""])
        found.requestOpenSession()
    }

    func deviceBrowser(_ browser: ICDeviceBrowser, didRemove device: ICDevice, moreGoing: Bool) {
        if device === scanner {
            fail("disconnected", "The scanner went away")
        }
    }

    // MARK: ICDeviceDelegate

    func didRemove(_ device: ICDevice) {}

    func device(_ device: ICDevice, didOpenSessionWithError error: Error?) {
        if let error {
            fail("open", error.localizedDescription)
        }
    }

    func device(_ device: ICDevice, didCloseSessionWithError error: Error?) {}

    func deviceDidBecomeReady(_ device: ICDevice) {
        guard let scanner else { return }
        emit(["event": "ready"])
        scanner.requestSelect(.flatbed)
    }

    func device(_ device: ICDevice, didEncounterError error: Error?) {
        if let error {
            fail("device", error.localizedDescription)
        }
    }

    // MARK: ICScannerDeviceDelegate

    func scannerDeviceDidBecomeAvailable(_ scanner: ICScannerDevice) {}

    func scannerDevice(_ scanner: ICScannerDevice, didSelect functionalUnit: ICScannerFunctionalUnit, error: Error?) {
        if let error {
            fail("select", error.localizedDescription)
        }
        // The delegate may be told twice about the same unit; one scan is enough.
        guard !started else { return }
        // The unit is reported as selected before its sizes and resolutions arrive; a scan asked
        // for in that moment fails, so look again until the scanner has described itself.
        if scanner.selectedFunctionalUnit.supportedResolutions.isEmpty {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
                self.scannerDevice(scanner, didSelect: functionalUnit, error: nil)
            }
            return
        }
        started = true
        let unit = scanner.selectedFunctionalUnit
        unit.measurementUnit = .inches
        guard let out = options.out else {
            // A probe: the scanner opened a session and described its glass, which is all it asks.
            scanner.requestCloseSession()
            emit([
                "event": "probe",
                "name": scanner.name ?? "",
                "resolutions": unit.supportedResolutions.map { $0 },
                "width": unit.physicalSize.width,
                "height": unit.physicalSize.height,
            ])
            exit(0)
        }
        unit.pixelDataType = options.gray ? .gray : .RGB
        unit.bitDepth = .depth8Bits
        unit.resolution = nearestResolution(unit)
        unit.scanArea = NSRect(origin: .zero, size: unit.physicalSize)
        scanner.transferMode = .fileBased
        scanner.downloadsDirectory = out.deletingLastPathComponent()
        scanner.documentName = out.deletingPathExtension().lastPathComponent
        scanner.documentUTI = formats[options.format]!
        emit(["event": "scanning", "dpi": unit.resolution])
        scanner.requestScan()
    }

    /** The supported resolution closest to the one asked for; the scanner refuses any other. */
    func nearestResolution(_ unit: ICScannerFunctionalUnit) -> Int {
        var best = options.dpi
        var distance = Int.max
        for candidate in unit.supportedResolutions where abs(candidate - options.dpi) < distance {
            best = candidate
            distance = abs(candidate - options.dpi)
        }
        return best
    }

    func scannerDevice(_ scanner: ICScannerDevice, didScanTo url: URL) {
        scanned = url
    }

    func scannerDevice(_ scanner: ICScannerDevice, didCompleteScanWithError error: Error?) {
        if let error {
            fail("scan", error.localizedDescription)
        }
        guard let scanned, let out = options.out else {
            fail("noFile", "The scanner finished without a file")
        }
        // The framework picks the extension itself and never overwrites, so move the file into place.
        if scanned.standardizedFileURL != out.standardizedFileURL {
            do {
                _ = try FileManager.default.replaceItemAt(out, withItemAt: scanned)
            } catch {
                fail("save", error.localizedDescription)
            }
        }
        scanner.requestCloseSession()
        emit(["event": "done", "path": out.path])
        exit(0)
    }
}

let options = parseOptions(CommandLine.arguments)
let session = Session(options: options)
session.start()

if options.command == "list" {
    DispatchQueue.main.asyncAfter(deadline: .now() + options.wait) {
        emit(["event": "list", "scanners": session.seen])
        exit(0)
    }
} else {
    DispatchQueue.main.asyncAfter(deadline: .now() + min(options.find, options.timeout)) {
        if session.scanner == nil {
            fail("notFound", "The scanner did not answer")
        }
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + options.timeout) {
        fail("timeout", options.command == "probe" ? "The scanner did not describe itself in time" : "The scan did not finish in time")
    }
}
RunLoop.main.run()
