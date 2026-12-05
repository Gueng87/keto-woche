// Datumshilfen mit lokalen Datumsteilen (nie toISOString, das rechnet in UTC).

const pad = (n) => String(n).padStart(2, "0");

function parse(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function format(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function addDays(iso, n) {
  const d = parse(iso);
  d.setDate(d.getDate() + n);
  return format(d);
}

// 0 = Sonntag, 6 = Samstag
export function weekday(iso) {
  return parse(iso).getDay();
}

export function isWeekend(iso) {
  const w = weekday(iso);
  return w === 0 || w === 6;
}

export function todayIso(now = new Date()) {
  return format(now);
}
