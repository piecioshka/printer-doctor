const { pickTestQueue } = require("../src/diagnosis/test-queue");

const queue = (name, over = {}) => ({
  name,
  connection: "network",
  state: "idle",
  acceptingJobs: true,
  isDefault: false,
  ...over,
});
const printer = (queues, over = {}) => ({ usbConnected: null, queues, ...over });

describe("pickTestQueue", () => {
  it("skips a USB queue of an unplugged printer for the network queue", () => {
    const result = pickTestQueue(printer([queue("usb", { connection: "usb" }), queue("net")], { usbConnected: false }));
    expect(result).toEqual({ queue: "net", blocked: null });
  });

  it("prefers the default queue among those that can print", () => {
    const result = pickTestQueue(printer([queue("a"), queue("b", { isDefault: true })]));
    expect(result.queue).toBe("b");
  });

  it("skips stopped queues and queues that do not accept jobs", () => {
    const result = pickTestQueue(
      printer([queue("a", { state: "stopped" }), queue("b", { acceptingJobs: false }), queue("c")]),
    );
    expect(result.queue).toBe("c");
  });

  it("accepts a queue whose accepting flag is unknown", () => {
    expect(pickTestQueue(printer([queue("a", { acceptingJobs: null })])).queue).toBe("a");
  });

  it("reports why nothing can print", () => {
    const usb = queue("usb", { connection: "usb" });
    expect(pickTestQueue(printer([usb], { usbConnected: false }))).toEqual({ queue: null, blocked: "usb" });
    expect(pickTestQueue(printer([queue("a", { state: "stopped" })]))).toEqual({ queue: null, blocked: "stopped" });
    expect(pickTestQueue(printer([queue("a", { acceptingJobs: false })]))).toEqual({
      queue: null,
      blocked: "notAccepting",
    });
    expect(pickTestQueue(printer([]))).toEqual({ queue: null, blocked: "noQueue" });
  });
});
