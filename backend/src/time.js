// All business times use Asia/Bangkok (UTC+7, no DST) stored as DATETIME strings.
const BKK_OFFSET_MS = 7 * 60 * 60 * 1000;

export function nowBkk() {
  return new Date(Date.now() + BKK_OFFSET_MS);
}

function pad(n, len = 2) {
  return String(n).padStart(len, '0');
}

export function fmtSql(date) {
  return (
    `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ` +
    `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`
  );
}

export function nowSql() {
  return fmtSql(nowBkk());
}

export function addMinutesSql(minutes) {
  return fmtSql(new Date(nowBkk().getTime() + minutes * 60 * 1000));
}

export function addDaysSql(days) {
  return fmtSql(new Date(nowBkk().getTime() + days * 24 * 60 * 60 * 1000));
}

export function currentMonth() {
  const d = nowBkk();
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}

export function todayKey() {
  const d = nowBkk();
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
}

export function monthRange(month) {
  const [y, m] = month.split('-').map(Number);
  const start = `${y}-${pad(m)}-01 00:00:00`;
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  const end = `${ny}-${pad(nm)}-01 00:00:00`;
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { start, end, daysInMonth, year: y, monthIndex: m };
}

export function diffDaysCeil(fromSql, toSql) {
  const from = new Date(fromSql.replace(' ', 'T') + 'Z').getTime();
  const to = new Date(toSql.replace(' ', 'T') + 'Z').getTime();
  return Math.max(0, Math.ceil((to - from) / (24 * 60 * 60 * 1000)));
}
