const { buildModel, buildPrinters } = require("../src/diagnosis/model");
const { load } = require("./helpers/load-snapshot");

const brother = (scenario) => buildPrinters(load(scenario)).find((p) => p.name.startsWith("Brother"));

describe("buildPrinters", () => {
  it("models the Brother printer from toner-empty", () => {
    const printer = brother("toner-empty");
    expect(printer.serial).toBe("X00000A0B000000");
    expect(printer.usbConnected).toBe(true);
    expect(printer.name).toBe("Brother HL-1210W series");
    expect(printer.supplies).toEqual([
      { name: "Black", type: "toner", level: 0, reportedAt: new Date(1795468123 * 1000) },
    ]);
    const queue = printer.queues[0];
    expect(queue.reportedAt).toEqual(new Date(1795468211 * 1000));
    expect(queue.connection).toBe("usb");
    expect(queue.state).toBe("idle");
    expect(queue.acceptingJobs).toBe(true);
    expect(queue.reasons).toContain("toner-empty-report");
  });

  it("keeps every job, newest first", () => {
    const { jobs } = brother("toner-empty").queues[0];
    expect(jobs).toHaveLength(354);
    expect(jobs[0].id).toBeGreaterThan(jobs[1].id);
    expect(typeof jobs[0].pagesPrinted).toBe("number");
    expect(jobs[0].createdAt).toBeInstanceOf(Date);
  });

  it("models the scanner as its own kind of device, after the printers", () => {
    const { devices } = buildModel(load("toner-empty"));
    expect(devices.map((d) => [d.kind, d.name])).toEqual([
      ["printer", "Brother HL-1210W series"],
      ["scanner", "Canon LiDE 400"],
    ]);
    const scanner = devices[1];
    expect(scanner).toMatchObject({ id: "Canon_LiDE_400", isDefault: false, usbConnected: false });
    expect(scanner.queues).toHaveLength(1);
    expect(Object.keys(scanner.queues[0]).sort()).toEqual(
      ["acceptingJobs", "connection", "name", "reportedAt", "state", "uri"].sort(),
    );
    expect(scanner.queues[0]).toMatchObject({ name: "Canon_LiDE_400", connection: "usb" });
  });

  it("sees an ippusb scanner in ioreg by vendor and product name", () => {
    const snapshot = load("toner-empty");
    snapshot.usb +=
      '\n+-o Scanner@1  <class IOUSBHostDevice>\n  {\n    "USB Vendor Name" = "Canon"\n    "USB Product Name" = "CanoScan LiDE 400"\n  }\n';
    expect(buildModel(snapshot).devices.find((d) => d.kind === "scanner").usbConnected).toBe(true);
  });

  it("takes the serial number of a scanner from its USB device, none when it is not attached", () => {
    const attached = buildModel(load("ready")).devices.find((d) => d.kind === "scanner");
    expect(attached).toMatchObject({ usbConnected: true, serial: "A0B000" });
    const unplugged = buildModel(load("toner-empty")).devices.find((d) => d.kind === "scanner");
    expect(unplugged.serial).toBeNull();
  });

  it("leaves an ippusb scanner unknown when only the vendor is in ioreg", () => {
    const snapshot = load("toner-empty");
    snapshot.usb +=
      '\n+-o Scanner@1  <class IOUSBHostDevice>\n  {\n    "USB Vendor Name" = "Canon"\n    "USB Product Name" = "Some Other Name"\n  }\n';
    expect(buildModel(snapshot).devices.find((d) => d.kind === "scanner").usbConnected).toBeNull();
  });

  it("marks the printer behind the default queue", () => {
    expect(brother("toner-empty").isDefault).toBe(true);
    const snapshot = load("toner-empty");
    snapshot.defaultDestination = null;
    expect(buildPrinters(snapshot)[0].isDefault).toBe(false);
  });

  it("puts the default printer first, other printers by name, then scanners by name", () => {
    const snapshot = load("toner-empty");
    const printer = snapshot.queues.Brother_HL_1210W_series.printer;
    for (const name of ["Zed", "Alpha"]) {
      snapshot.devices += `\ndevice for ${name}: dnssd://${name}._ipp._tcp.local/`;
      snapshot.queues[name] = { printer: printer.replace(/Brother HL-1210W series/g, name), jobs: null, error: null };
    }
    snapshot.devices += "\ndevice for Aaa_scan: ippusb://00000000-0000-1000-8000-000000000009";
    snapshot.queues.Aaa_scan = {
      printer: snapshot.queues.Canon_LiDE_400.printer.replaceAll("Canon LiDE 400", "Aaa scan"),
      jobs: null,
      error: null,
    };
    snapshot.defaultDestination = "system default destination: Zed\n";
    const { devices } = buildModel(snapshot);
    expect(devices.map((d) => [d.kind, d.isDefault, d.name])).toEqual([
      ["printer", true, "Zed"],
      ["printer", false, "Alpha"],
      ["printer", false, "Brother HL-1210W series"],
      ["scanner", false, "Aaa scan"],
      ["scanner", false, "Canon LiDE 400"],
    ]);
  });

  it("keeps a multifunction device that also scans", () => {
    const snapshot = load("toner-empty");
    const queue = snapshot.queues.Canon_LiDE_400;
    // Scanner bit 0x2000000 together with the multifunction bit 0x4000000.
    queue.printer = queue.printer.replace(
      "printer-type (enum) = 44040260",
      `printer-type (enum) = ${44040260 + 0x4000000}`,
    );
    const model = buildModel(snapshot);
    expect(model.devices.map((d) => d.kind)).toEqual(["printer", "printer"]);
  });

  it("leaves the time unknown when the printer never reported one", () => {
    const snapshot = load("toner-empty");
    const queue = snapshot.queues.Brother_HL_1210W_series;
    queue.printer = queue.printer.replace(
      /printer-state-change-time \(integer\) = \d+/,
      "printer-state-change-time (integer) = 0",
    );
    queue.printer = queue.printer.replace(/marker-change-time \(integer\) = \d+/, "marker-change-time (integer) = 0");
    const [printer] = buildPrinters(snapshot);
    expect(printer.queues[0].reportedAt).toBeNull();
    expect(printer.supplies[0].reportedAt).toBeNull();
  });

  it("reports unplugged USB printers", () => {
    expect(brother("unplugged").usbConnected).toBe(false);
  });

  it("reads healthy and stopped queues", () => {
    expect(brother("healthy").supplies[0].level).toBe(80);
    expect(brother("healthy").queues[0].reasons).toEqual(["none"]);
    const queue = brother("queue-stopped").queues[0];
    expect(queue.state).toBe("stopped");
    expect(queue.acceptingJobs).toBe(false);
  });

  it("sees the held job", () => {
    expect(brother("held-job").queues[0].jobs[0].state).toBe("pending-held");
  });

  it("returns nothing when no printers exist", () => {
    expect(buildPrinters(load("no-printers"))).toEqual([]);
  });

  it("groups USB and network queues of one model", () => {
    const snapshot = load("toner-empty");
    snapshot.devices += "\ndevice for Brother_net: dnssd://Brother._ipp._tcp.local/";
    snapshot.queues.Brother_net = {
      printer: snapshot.queues.Brother_HL_1210W_series.printer,
      jobs: null,
      error: null,
    };
    const printers = buildPrinters(snapshot).filter((p) => p.name.startsWith("Brother"));
    expect(printers).toHaveLength(1);
    expect(printers[0].queues.map((q) => q.connection)).toEqual(["usb", "network"]);
  });

  it("maps negative supply levels to null", () => {
    const snapshot = load("toner-empty");
    const queue = snapshot.queues.Brother_HL_1210W_series;
    queue.printer = queue.printer.replace(/marker-levels \(integer\) = 0/, "marker-levels (integer) = -2");
    expect(buildPrinters(snapshot)[0].supplies[0].level).toBeNull();
  });
});

describe("buildPrinters without a serial", () => {
  it("leaves usbConnected unknown for a USB queue with no serial", () => {
    const snapshot = load("toner-empty");
    snapshot.devices = snapshot.devices.replace(/[?&]serial=[^\s&]+/, "");
    const printer = buildPrinters(snapshot).find((p) => p.name.startsWith("Brother"));
    expect(printer.serial).toBeNull();
    expect(printer.usbConnected).toBeNull();
  });
});

describe("buildPrinters with an ippusb queue", () => {
  it("reports a printer that is not in ioreg as unplugged", () => {
    const snapshot = load("toner-empty");
    snapshot.devices = snapshot.devices.replace(/usb:\/\/[^\s]+/, "ippusb://00000000-0000-1000-8000-000000000002");
    snapshot.usb = "";
    const printer = buildPrinters(snapshot)[0];
    expect(printer.queues[0].connection).toBe("usb");
    expect(printer.usbConnected).toBe(false);
  });
});
