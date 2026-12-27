const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
export const MONTH_KEY_PATTERN = /^\d{4}-\d{2}$/;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export interface ISTParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  hours: number;
  minutes: number;
  seconds: number;
  weekday: number; // 0=Sun..6=Sat
}

export function getISTParts(date: Date = new Date()): ISTParts {
  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hours: shifted.getUTCHours(),
    minutes: shifted.getUTCMinutes(),
    seconds: shifted.getUTCSeconds(),
    weekday: shifted.getUTCDay(),
  };
}

export function getISTDateKey(date: Date = new Date()): string {
  const parts = getISTParts(date);
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

export function getISTMonthKey(dateKey: string = getISTDateKey()): string {
  return dateKey.slice(0, 7);
}

export function isValidDateKey(value: string): boolean {
  if (!DATE_KEY_PATTERN.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function isValidMonthKey(value: string): boolean {
  if (!MONTH_KEY_PATTERN.test(value)) return false;
  const [y, m] = value.split('-').map(Number);
  return y >= 2000 && y <= 2100 && m >= 1 && m <= 12;
}

export function parseDateKeyUTC(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const dt = parseDateKeyUTC(dateKey);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}`;
}

/**
 * Returns the Sunday-to-Saturday IST week containing anchorDate.
 */
export function getWeekDateKeys(anchorDate: string): {
  startDate: string;
  endDate: string;
  dateKeys: string[];
} {
  const dt = parseDateKeyUTC(anchorDate);
  const weekday = dt.getUTCDay(); // 0 = Sun
  const startDate = shiftDateKey(anchorDate, -weekday);
  const dateKeys: string[] = [];
  for (let i = 0; i < 7; i++) {
    dateKeys.push(shiftDateKey(startDate, i));
  }
  return {
    startDate,
    endDate: dateKeys[6],
    dateKeys,
  };
}

export function getMonthDateKeys(monthKey: string): {
  startDate: string;
  endDate: string;
  firstWeekday: number; // 0 = Sun
  daysInMonth: number;
  dateKeys: string[];
} {
  const [y, m] = monthKey.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const last = new Date(Date.UTC(y, m, 0));
  const daysInMonth = last.getUTCDate();
  const dateKeys: string[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    dateKeys.push(`${y}-${pad2(m)}-${pad2(d)}`);
  }
  return {
    startDate: dateKeys[0],
    endDate: dateKeys[dateKeys.length - 1],
    firstWeekday: first.getUTCDay(),
    daysInMonth,
    dateKeys,
  };
}

export function getMsUntilNextISTMidnight(now: Date = new Date()): number {
  const parts = getISTParts(now);
  const elapsedTodayMs =
    ((parts.hours * 60 + parts.minutes) * 60 + parts.seconds) * 1000 +
    now.getUTCMilliseconds();
  const remaining = DAY_MS - elapsedTodayMs;
  return Math.max(0, remaining);
}

export function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
}

export function formatDurationCompact(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  if (m > 0) return `${m}m`;
  if (s > 0) return `${s}s`;
  return '0m';
}

export function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function formatDateLong(dateKey: string): string {
  const dt = parseDateKeyUTC(dateKey);
  return `${DAYS_LONG[dt.getUTCDay()]}, ${dt.getUTCDate()} ${MONTHS_LONG[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`;
}

export function formatDateShort(dateKey: string): string {
  const dt = parseDateKeyUTC(dateKey);
  return `${MONTHS_SHORT[dt.getUTCMonth()]} ${dt.getUTCDate()}`;
}

export function formatDateMedium(dateKey: string): string {
  const dt = parseDateKeyUTC(dateKey);
  return `${DAYS_SHORT[dt.getUTCDay()]}, ${MONTHS_SHORT[dt.getUTCMonth()]} ${dt.getUTCDate()}`;
}

export function formatMonthLong(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  return `${MONTHS_LONG[m - 1]} ${y}`;
}

export function getShortWeekday(dateKey: string): string {
  const dt = parseDateKeyUTC(dateKey);
  return DAYS_SHORT[dt.getUTCDay()];
}
