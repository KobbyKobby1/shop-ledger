import assert from 'assert';

// These modules import the DB pool, which needs a URL to construct (it never connects here).
process.env.DATABASE_URL ??= 'postgresql://unused@localhost/unused';
const { oldestUnpaid, ageText } = require('../src/db/credit');
const { exceptionLines, attentionBlock } = require('../src/reports/exceptions');

// Debt aging, first in first out: 3 credit sales, one partial repayment.
const d = (iso: string) => new Date(`${iso}T12:00:00Z`);
const debts = [
  { at: d('2026-10-01'), amount: 50 },
  { at: d('2026-10-05'), amount: 30 },
  { at: d('2026-10-10'), amount: 40 },
];
assert.deepEqual(oldestUnpaid(debts, 0), d('2026-10-01'), 'nothing paid: the first sale is oldest');
assert.deepEqual(oldestUnpaid(debts, 60), d('2026-10-05'), '60 paid clears the first sale and part of the second');
assert.deepEqual(oldestUnpaid(debts, 80), d('2026-10-10'), 'exactly covering two sales moves to the third');
assert.equal(oldestUnpaid(debts, 120), null, 'all paid');
assert.deepEqual(oldestUnpaid([...debts].reverse(), 60), d('2026-10-05'), 'order of rows does not matter');
assert.equal(ageText(0), 'today');
assert.equal(ageText(1), '1 day');
assert.equal(ageText(18), '18 days');

// One test per rule. "Today" is Mon 19 Oct 2026.
const on = { y: 2026, m: 10, d: 19 };
const none = { debtors: [], promises: [], staleDeliveries: [], closes: [], creditors: [] };

// Overdue credit: over 14 days.
assert.deepEqual(
  exceptionLines({ ...none, debtors: [{ id: 1, name: 'Kwame', balance: 120, oldestUnpaidDays: 18 }, { id: 2, name: 'Ama', balance: 40, oldestUnpaidDays: 3 }] }, on),
  ['Kwame owes GHS 120.00 · 18 days'],
  'only debts older than 14 days'
);
// Broken promise: date passed, still owing; replaces that customer's overdue line.
assert.deepEqual(
  exceptionLines(
    {
      ...none,
      debtors: [{ id: 1, name: 'Kwame', balance: 120, oldestUnpaidDays: 18 }, { id: 2, name: 'Ama', balance: 40, oldestUnpaidDays: 3 }],
      promises: [{ customerId: 1, day: '2026-10-16' }, { customerId: 2, day: '2026-10-19' }],
    },
    on
  ),
  ['Kwame promised to pay by Fri 16 Oct, still owes GHS 120.00'],
  'a promise for today is not broken yet; a broken one is listed once'
);
// Stale deliveries.
assert.deepEqual(exceptionLines({ ...none, staleDeliveries: ['41', '44'] }, on), ['2 deliveries pending over a day (#41, #44)']);
// Cash count off.
assert.deepEqual(
  exceptionLines({ ...none, closes: [{ day: '2026-10-13', counted: 770, expected: 820 }, { day: '2026-10-14', counted: 500, expected: 500 }] }, on),
  ['Cash was short GHS 50.00 on Tue 13 Oct'],
  'balanced days are not listed'
);
// Old supplier bills: over 30 days.
assert.deepEqual(
  exceptionLines({ ...none, creditors: [{ name: 'Mama Ngozi', balance: 500, oldestUnpaidDays: 36 }, { name: 'Kofi', balance: 90, oldestUnpaidDays: 10 }] }, on),
  ['Mama Ngozi: you owe GHS 500.00 · 36 days']
);

// The block at the top of a report.
assert.equal(attentionBlock([]), '✅ All clear: nothing needs your attention.');
const block = attentionBlock(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
assert.ok(block.startsWith('*Needs your attention*\n⚠️ a'), 'heading then items');
assert.ok(block.endsWith('…and 2 more. Send EXCEPTIONS to see them all.'), 'capped at 5 lines');

console.log('ok - debt aging and exceptions');
