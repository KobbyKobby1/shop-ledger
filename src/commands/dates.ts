// Calendar days in the shops' timezone, as plain year/month/day, so report
// periods never drift by a time-of-day or a server running in another zone.
// ponytail: one timezone for every shop (Ghana); store it per business if shops elsewhere sign up.
export const TIMEZONE = 'Africa/Accra';

export interface Day {
  y: number;
  m: number; // 1-12
  d: number;
}

/** A report period: both ends inclusive. */
export interface DayRange {
  from: Day;
  to: Day;
  label: string;
}

export type Period = 'DAY' | 'WEEK' | 'MONTH' | 'QUARTER' | 'HALF' | 'YEAR';

const DAY_MS = 86_400_000;
const toMs = (x: Day) => Date.UTC(x.y, x.m - 1, x.d);
const fromMs = (ms: number): Day => {
  const t = new Date(ms);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
};
export const addDays = (x: Day, n: number): Day => fromMs(toMs(x) + n * DAY_MS);
const compare = (a: Day, b: Day) => toMs(a) - toMs(b);
const pad = (n: number) => String(n).padStart(2, '0');

/** "2026-10-02", for SQL date parameters. */
export const isoDay = (x: Day) => `${x.y}-${pad(x.m)}-${pad(x.d)}`;

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2 Oct 2026" */
export const formatDay = (x: Day) => `${x.d} ${MONTH_NAMES[x.m - 1]} ${x.y}`;
/** "1 Sep – 30 Sep 2026", or "2 Oct 2026" for a single day. */
export function formatRange(from: Day, to: Day): string {
  if (compare(from, to) === 0) return formatDay(from);
  const left = from.y === to.y ? `${from.d} ${MONTH_NAMES[from.m - 1]}` : formatDay(from);
  return `${left} – ${formatDay(to)}`;
}

/** Today's date in the shops' timezone. */
export function today(now = new Date()): Day {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return { y: get('year'), m: get('month'), d: get('day') };
}

/** Current time of day in the shops' timezone, "HH:MM". */
export function timeNow(now = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, hour: '2-digit', minute: '2-digit', hour12: false })
    .format(now)
    .replace(/^24/, '00');
}

function isRealDay(x: Day): boolean {
  const back = fromMs(toMs(x));
  return back.y === x.y && back.m === x.m && back.d === x.d;
}

/** First day of the period containing `day`. Weeks start on Monday. */
function periodStart(period: Period, day: Day): Day {
  switch (period) {
    case 'DAY':
      return day;
    case 'WEEK':
      return addDays(day, -((new Date(toMs(day)).getUTCDay() + 6) % 7));
    case 'MONTH':
      return { ...day, d: 1 };
    case 'QUARTER':
      return { y: day.y, m: Math.floor((day.m - 1) / 3) * 3 + 1, d: 1 };
    case 'HALF':
      return { y: day.y, m: day.m <= 6 ? 1 : 7, d: 1 };
    case 'YEAR':
      return { y: day.y, m: 1, d: 1 };
  }
}

const PERIOD_NAMES: Record<Period, string> = {
  DAY: 'day',
  WEEK: 'week',
  MONTH: 'month',
  QUARTER: 'quarter',
  HALF: 'half-year',
  YEAR: 'year',
};

/**
 * The current period so far ("this month": 1st to today), or with `previous`
 * the whole period before it ("last month").
 */
export function periodRange(period: Period, previous: boolean, on: Day): DayRange {
  const start = periodStart(period, on);
  if (!previous) {
    const label = period === 'DAY' ? 'Today' : `This ${PERIOD_NAMES[period]}`;
    return { from: start, to: on, label };
  }
  const lastEnd = addDays(start, -1);
  const label = period === 'DAY' ? 'Yesterday' : `Last ${PERIOD_NAMES[period]}`;
  return { from: periodStart(period, lastEnd), to: lastEnd, label };
}

/** True if `day` is the last day of its period (when an automatic summary goes out). */
export function isPeriodEnd(period: Period, day: Day): boolean {
  return compare(periodStart(period, addDays(day, 1)), addDays(day, 1)) === 0;
}

// Words owners might use for each period.
const PERIOD_WORDS: Record<string, Period> = {
  DAY: 'DAY', DAILY: 'DAY', TODAY: 'DAY',
  WEEK: 'WEEK', WEEKLY: 'WEEK',
  MONTH: 'MONTH', MONTHLY: 'MONTH',
  QUARTER: 'QUARTER', QUARTERLY: 'QUARTER',
  HALF: 'HALF', 'HALF YEAR': 'HALF', 'HALF-YEAR': 'HALF', HALFYEAR: 'HALF', BIANNUAL: 'HALF',
  BIANNUALLY: 'HALF', 'BI-ANNUAL': 'HALF', 'BI-ANNUALLY': 'HALF', 'SIX MONTHS': 'HALF',
  'HALF-YEARLY': 'HALF', 'HALF YEARLY': 'HALF', HALFYEARLY: 'HALF',
  YEAR: 'YEAR', YEARLY: 'YEAR', ANNUAL: 'YEAR', ANNUALLY: 'YEAR',
};

/**
 * "MONTH", "this month", "last quarter", "yesterday", "biannual"...
 * -> { period, previous }, or null if it isn't a period word.
 */
export function parsePeriod(text: string): { period: Period; previous: boolean } | null {
  const t = text.trim().toUpperCase().replace(/\s+/g, ' ');
  if (t === '') return { period: 'DAY', previous: false };
  if (t === 'YESTERDAY') return { period: 'DAY', previous: true };
  const m = t.match(/^(?:(THIS|LAST|PREVIOUS)\s+)?(.+)$/)!;
  const period = PERIOD_WORDS[m[2]];
  return period ? { period, previous: m[1] === 'LAST' || m[1] === 'PREVIOUS' } : null;
}

// One end of a custom range: the span of days it covers, and whether the year was typed.
interface Span {
  from: Day;
  to: Day;
  yearGiven: boolean;
}

/** "sep", "Sept.", "september" -> 9; at least 3 letters of the month's name. */
function monthIndex(word: string): number | null {
  const w = word.toLowerCase().replace(/\.$/, '');
  if (w.length < 3) return null;
  const i = MONTHS.findIndex((m) => m.startsWith(w));
  return i === -1 ? null : i + 1;
}

const lastDayOfMonth = (y: number, m: number): Day => addDays(m === 12 ? { y: y + 1, m: 1, d: 1 } : { y, m: m + 1, d: 1 }, -1);

function parseSpan(token: string, on: Day): Span | null {
  const t = token.trim().toLowerCase();
  const year = (s: string | undefined) => (s === undefined ? on.y : s.length === 2 ? 2000 + Number(s) : Number(s));
  const day = (x: Day, yearGiven: boolean): Span | null => (isRealDay(x) ? { from: x, to: x, yearGiven } : null);

  if (t === 'today') return day(on, true);
  if (t === 'yesterday') return day(addDays(on, -1), true);

  // 1/9/2026, 1.9.26, 1/9
  let m = t.match(/^(\d{1,2})[/.](\d{1,2})(?:[/.](\d{4}|\d{2}))?$/);
  if (m) return day({ y: year(m[3]), m: Number(m[2]), d: Number(m[1]) }, m[3] !== undefined);

  // 1 sep 2026, 1st september
  m = t.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z.]+)(?:\s+(\d{4}))?$/);
  if (m) {
    const month = monthIndex(m[2]);
    return month ? day({ y: year(m[3]), m: month, d: Number(m[1]) }, m[3] !== undefined) : null;
  }

  // sep, september 2025 (whole month)
  m = t.match(/^([a-z.]+)(?:\s+(\d{4}))?$/);
  if (m) {
    const month = monthIndex(m[1]);
    if (!month) return null;
    const y = year(m[2]);
    return { from: { y, m: month, d: 1 }, to: lastDayOfMonth(y, month), yearGiven: m[2] !== undefined };
  }

  // 2025 (whole year)
  m = t.match(/^(\d{4})$/);
  if (m) {
    const y = Number(m[1]);
    return { from: { y, m: 1, d: 1 }, to: { y, m: 12, d: 31 }, yearGiven: true };
  }
  return null;
}

/**
 * A custom date range, statement-style. Dates are day/month (Ghana order).
 *   "1/9/2026 - 30/9/2026", "1/9 to 15/9", "sep 2026", "jan - mar 2026",
 *   "2025", "1 sep - today", "15/9" (one day)
 * A year typed only on the end applies to the start too ("jan - mar 2026");
 * if that puts the start after the end, the start is the year before
 * ("nov - feb 2026" = Nov 2025 to Feb 2026). Returns null if unreadable.
 */
export function parseDateRange(text: string, on: Day): DayRange | null {
  const parts = text.trim().split(/\s*(?:\bto\b|\btill\b|\buntil\b|–|—|-)\s*/i).filter(Boolean);
  if (parts.length === 0 || parts.length > 2) return null;

  const start = parseSpan(parts[0], on);
  const end = parts.length === 2 ? parseSpan(parts[1], on) : start;
  if (!start || !end) return null;

  let from = start.from;
  if (parts.length === 2 && !start.yearGiven && end.yearGiven) {
    from = { ...from, y: end.to.y };
    if (compare(from, end.to) > 0) from = { ...from, y: from.y - 1 };
  }
  if (!isRealDay(from) || compare(from, end.to) > 0) return null;
  return { from, to: end.to, label: formatRange(from, end.to) };
}

/** "20:00", "9pm", "9:30pm", "2130" -> "HH:MM", or null. */
export function parseTime(text: string): string | null {
  const t = text.trim().toLowerCase().replace(/\s+/g, '');
  const m = t.match(/^(\d{1,2})(?::?(\d{2}))?(am|pm)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[3] === 'pm' ? 12 : 0);
  }
  return h <= 23 && min <= 59 ? `${pad(h)}:${pad(min)}` : null;
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const weekday = (x: Day) => new Date(toMs(x)).getUTCDay();

/** "Fri 24 Oct" */
export const formatShortDay = (x: Day) =>
  `${WEEKDAYS[weekday(x)].slice(0, 1).toUpperCase()}${WEEKDAYS[weekday(x)].slice(1, 3)} ${x.d} ${MONTH_NAMES[x.m - 1]}`;

/** Day from an ISO "2026-10-24" (or a pg DATE string). */
export const dayFromIso = (iso: string): Day => {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return { y, m, d };
};

export const isBefore = (a: Day, b: Day) => compare(a, b) < 0;

/**
 * A day coming up, for promises: "friday" (the next one, or today if it is
 * Friday), "tomorrow", "today", "next week" (7 days), "25/10", "25 oct".
 * A date without a year that has already passed means next year's.
 */
export function parseFutureDay(text: string, on: Day): Day | null {
  const typed = text.trim().toLowerCase().replace(/\s+/g, ' ');
  if (typed === 'next week') return addDays(on, 7);
  const t = typed.replace(/^(on|by|next) /, '');
  if (t === 'today') return on;
  if (t === 'tomorrow' || t === 'tmrw' || t === 'tmr') return addDays(on, 1);
  const w = WEEKDAYS.findIndex((name) => t.length >= 3 && name.startsWith(t.replace(/\.$/, '')));
  if (w !== -1) return addDays(on, (w - weekday(on) + 7) % 7);
  const span = parseSpan(t, on);
  if (!span || compare(span.from, span.to) !== 0) return null;
  return !span.yearGiven && compare(span.from, on) < 0 ? { ...span.from, y: span.from.y + 1 } : span.from;
}
