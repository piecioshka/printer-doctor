const pad = (number) => String(number).padStart(2, "0");

/** `YYYY-MM-DD HH:mm` in local time, 24 h. */
function formatDate(date) {
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

module.exports = { formatDate };
