import assert from 'assert';
import { periodRange, isPeriodEnd, parsePeriod, parseDateRange, parseTime, formatRange, parseFutureDay, formatShortDay, Day } from '../src/commands/dates';

const day = (y: number, m: number, d: number): Day => ({ y, m, d });
const eq = (actual: unknown, expected: unknown, label: string) => assert.deepStrictEqual(actual, expected, label);
const span = (r: { from: Day; to: Day } | null) => (r ? [r.from, r.to] : null);

// Friday 2 Oct 2026.
const fri = day(2026, 10, 2);

// "This X" runs from the start of the period to today; "last X" is the whole previous one.
eq(span(periodRange('DAY', false, fri)), [fri, fri], 'today');
eq(span(periodRange('DAY', true, fri)), [day(2026, 10, 1), day(2026, 10, 1)], 'yesterday');
eq(span(periodRange('WEEK', false, fri)), [day(2026, 9, 28), fri], 'this week starts Monday');
eq(span(periodRange('WEEK', true, fri)), [day(2026, 9, 21), day(2026, 9, 27)], 'last week Mon-Sun');
eq(span(periodRange('MONTH', true, fri)), [day(2026, 9, 1), day(2026, 9, 30)], 'last month');
eq(span(periodRange('MONTH', true, day(2026, 3, 15))), [day(2026, 2, 1), day(2026, 2, 28)], 'last month = February');
eq(span(periodRange('QUARTER', false, fri)), [day(2026, 10, 1), fri], 'this quarter (Q4)');
eq(span(periodRange('QUARTER', true, fri)), [day(2026, 7, 1), day(2026, 9, 30)], 'last quarter (Q3)');
eq(span(periodRange('HALF', false, fri)), [day(2026, 7, 1), fri], 'this half-year');
eq(span(periodRange('HALF', true, fri)), [day(2026, 1, 1), day(2026, 6, 30)], 'last half-year');
eq(span(periodRange('YEAR', true, day(2026, 1, 5))), [day(2025, 1, 1), day(2025, 12, 31)], 'last year');
eq(periodRange('MONTH', false, fri).label, 'This month', 'label');

// When automatic summaries go out: the last day of each period.
assert.ok(isPeriodEnd('DAY', fri), 'every day ends a day');
assert.ok(isPeriodEnd('WEEK', day(2026, 10, 4)) && !isPeriodEnd('WEEK', fri), 'weeks end on Sunday');
assert.ok(isPeriodEnd('MONTH', day(2026, 9, 30)) && !isPeriodEnd('MONTH', day(2026, 9, 29)), 'month end');
assert.ok(isPeriodEnd('MONTH', day(2028, 2, 29)), 'leap-year February');
assert.ok(isPeriodEnd('QUARTER', day(2026, 9, 30)) && !isPeriodEnd('QUARTER', day(2026, 8, 31)), 'quarter end');
assert.ok(isPeriodEnd('HALF', day(2026, 6, 30)) && !isPeriodEnd('HALF', day(2026, 9, 30)), 'half-year end');
assert.ok(isPeriodEnd('YEAR', day(2026, 12, 31)) && !isPeriodEnd('YEAR', day(2026, 11, 30)), 'year end');

eq(parsePeriod(''), { period: 'DAY', previous: false }, 'REPORT alone = today');
eq(parsePeriod('last month'), { period: 'MONTH', previous: true }, 'last month');
eq(parsePeriod('BIANNUAL'), { period: 'HALF', previous: false }, 'biannual');
eq(parsePeriod('this quarter'), { period: 'QUARTER', previous: false }, 'this quarter');
eq(parsePeriod('yesterday'), { period: 'DAY', previous: true }, 'yesterday');
eq(parsePeriod('annually'), { period: 'YEAR', previous: false }, 'annually');
eq(parsePeriod('1/9 - 30/9'), null, 'a date range is not a period word');

// Custom ranges (day/month order).
eq(span(parseDateRange('1/9/2026 - 30/9/2026', fri)), [day(2026, 9, 1), day(2026, 9, 30)], 'd/m/yyyy range');
eq(span(parseDateRange('1/9 to 15/9', fri)), [day(2026, 9, 1), day(2026, 9, 15)], 'd/m without year = this year');
eq(span(parseDateRange('sep 2025', fri)), [day(2025, 9, 1), day(2025, 9, 30)], 'whole month');
eq(span(parseDateRange('September', fri)), [day(2026, 9, 1), day(2026, 9, 30)], 'month name without year');
eq(span(parseDateRange('jan - mar 2026', fri)), [day(2026, 1, 1), day(2026, 3, 31)], 'month range, year on the end');
eq(span(parseDateRange('nov - feb 2026', fri)), [day(2025, 11, 1), day(2026, 2, 28)], 'range across new year');
eq(span(parseDateRange('2025', fri)), [day(2025, 1, 1), day(2025, 12, 31)], 'whole year');
eq(span(parseDateRange('1st sept - today', fri)), [day(2026, 9, 1), fri], '1st sept to today');
eq(span(parseDateRange('15.9.26', fri)), [day(2026, 9, 15), day(2026, 9, 15)], 'one day, dots, 2-digit year');
eq(parseDateRange('30/9 - 1/9', fri), null, 'end before start rejected');
eq(parseDateRange('31/2/2026', fri), null, 'impossible date rejected');
eq(parseDateRange('blah', fri), null, 'nonsense rejected');
eq(parseDateRange('ma', fri), null, 'too short for a month');
eq(formatRange(day(2026, 9, 1), day(2026, 9, 30)), '1 Sep – 30 Sep 2026', 'range label');
eq(formatRange(day(2025, 11, 1), day(2026, 2, 28)), '1 Nov 2025 – 28 Feb 2026', 'range label across years');

eq(parseTime('20:00'), '20:00', '24h time');
eq(parseTime('9pm'), '21:00', '9pm');
eq(parseTime('9:30 pm'), '21:30', '9:30 pm');
eq(parseTime('12am'), '00:00', '12am is midnight');
eq(parseTime('2130'), '21:30', '2130');
eq(parseTime('25:00'), null, 'invalid hour');
eq(parseTime('13pm'), null, 'invalid 12h hour');

// Promise days (PROMISE Kwame friday), from Fri 2 Oct 2026.
eq(parseFutureDay('friday', fri), fri, 'today is Friday');
eq(parseFutureDay('monday', fri), day(2026, 10, 5), 'next Monday');
eq(parseFutureDay('on tue', fri), day(2026, 10, 6), '"on" + short weekday');
eq(parseFutureDay('tomorrow', fri), day(2026, 10, 3), 'tomorrow');
eq(parseFutureDay('next week', fri), day(2026, 10, 9), 'next week');
eq(parseFutureDay('25/10', fri), day(2026, 10, 25), 'a date this year');
eq(parseFutureDay('5/1', fri), day(2027, 1, 5), 'a past date without a year means next year');
eq(parseFutureDay('25 oct', fri), day(2026, 10, 25), 'day + month name');
eq(parseFutureDay('kwame', fri), null, 'not a day');
eq(formatShortDay(day(2026, 10, 24)), 'Sat 24 Oct', 'short day');

console.log('ok - dates, periods and ranges');
