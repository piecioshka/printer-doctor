/** Why a queue cannot print right now, `null` when it can. A stopped queue would still accept the job and print it later. */
function blockReason(queue, printer) {
  if (queue.connection === "usb" && printer.usbConnected === false) {
    return "usb";
  }
  if (queue.state === "stopped") {
    return "stopped";
  }
  return queue.acceptingJobs === false ? "notAccepting" : null;
}

/**
 * The queue the test page goes to: the first one that can print, the default queue first.
 * With none, `blocked` is the reason of the first queue (`usb`, `stopped`, `notAccepting`, `noQueue`).
 */
function pickTestQueue(printer) {
  const ordered = [...printer.queues].sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  const usable = ordered.find((queue) => blockReason(queue, printer) === null);
  if (usable) {
    return { queue: usable.name, blocked: null };
  }
  const first = printer.queues[0];
  return { queue: null, blocked: first ? blockReason(first, printer) : "noQueue" };
}

module.exports = { pickTestQueue };
