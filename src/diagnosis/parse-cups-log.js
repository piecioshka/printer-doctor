const LOG_LINE = /^([A-Za-z]) \[(\d{2})\/(\w{3})\/(\d{4}):(\d{2}):(\d{2}):(\d{2}) ([+-]\d{4})\] (.*)$/;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function parseErrorLog(text) {
  const entries = [];
  for (const line of text.split(/\r?\n/)) {
    const match = LOG_LINE.exec(line);
    const month = match ? MONTHS.indexOf(match[3]) : -1;
    if (month === -1) {
      continue;
    }
    const [, level, day, , year, hh, mm, ss, zone, rest] = match;
    const pad = (n) => String(n + 1).padStart(2, "0");
    const zoneIso = `${zone.slice(0, 3)}:${zone.slice(3)}`;
    const time = new Date(`${year}-${pad(month)}-${day}T${hh}:${mm}:${ss}${zoneIso}`);
    const job = /^\[Job (\d+)\] ?(.*)$/.exec(rest);
    entries.push({
      level,
      time,
      jobId: job ? Number(job[1]) : null,
      message: job ? job[2] : rest,
    });
  }
  return entries;
}

module.exports = { parseErrorLog };
