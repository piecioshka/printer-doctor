function parseLpstatDevices(text) {
  const devices = [];
  for (const line of text.split(/\r?\n/)) {
    const match = /^device for ([^:]+): (\S+)\s*$/.exec(line);
    if (match) {
      devices.push({ queue: match[1], uri: match[2] });
    }
  }
  return devices;
}

module.exports = { parseLpstatDevices };
