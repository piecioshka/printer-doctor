function readString(block, key) {
  const match = new RegExp(`"${key}" = "([^"]*)"`).exec(block);
  return match ? match[1] : null;
}

function parseUsbDevices(text) {
  const blocks = text.split(/^(?=\s*(?:\| )*\+-o )/m);
  const devices = [];
  for (const block of blocks) {
    const product = readString(block, "USB Product Name");
    if (product === null) {
      continue;
    }
    devices.push({
      vendor: readString(block, "USB Vendor Name") ?? "",
      product,
      serial: readString(block, "USB Serial Number"),
    });
  }
  return devices;
}

module.exports = { parseUsbDevices };
