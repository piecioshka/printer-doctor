const DROPPED = new Set(["status-code", "attributes-charset", "attributes-natural-language"]);
const ATTRIBUTE_LINE = /^\s+([\w.-]+) \(([^)]*)\) = ?(.*)$/;

// Splits on commas that are not inside {...} collections.
function splitTopLevel(value) {
  const parts = [];
  let depth = 0;
  let current = "";
  for (const char of value) {
    if (char === "{") depth += 1;
    if (char === "}") depth -= 1;
    if (char === "," && depth === 0) {
      parts.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  parts.push(current);
  return parts;
}

function parseIppTool(text) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => /^\s*RECEIVED:/.test(line));
  if (start === -1) {
    return [];
  }
  const groups = [];
  let current = {};
  const flush = () => {
    if (Object.keys(current).length > 0) {
      groups.push(current);
    }
    current = {};
  };
  for (const line of lines.slice(start + 1)) {
    if (/^\s*-- separator --\s*$/.test(line)) {
      flush();
      continue;
    }
    const match = ATTRIBUTE_LINE.exec(line);
    if (!match || DROPPED.has(match[1])) {
      continue;
    }
    const [, name, type, value] = match;
    current[name] = type.startsWith("1setOf") ? splitTopLevel(value) : value;
  }
  flush();
  return groups;
}

module.exports = { parseIppTool };
