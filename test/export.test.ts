import assert from 'assert';

process.env.DATABASE_URL ??= 'postgresql://unused@localhost/unused';
const { toCsv, transactionsCsv } = require('../src/reports/export');
const { receiptPdf } = require('../src/reports/receipt-pdf');

/** A minimal RFC 4180 reader, to check the file reads back as written. */
function readCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let f = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') (f += '"'), i++;
      else if (c === '"') quoted = false;
      else f += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') row.push(f), (f = '');
    else if (c === '\r' && text[i + 1] === '\n') row.push(f), rows.push(row), (row = []), (f = ''), i++;
    else f += c;
  }
  return rows;
}

const tricky = 'Mensah, Ama "Big Sister"\nOsu';
const buf: Buffer = toCsv([['Name', 'Amount'], [tricky, '12.50'], ['Kwame', null]]);
const text = buf.toString('utf8');
assert.ok(text.startsWith('﻿'), 'starts with a UTF-8 BOM so Excel reads names right');
assert.deepEqual(readCsv(text.slice(1)), [['Name', 'Amount'], [tricky, '12.50'], ['Kwame', '']], 'commas, quotes and line breaks round-trip');

// A customer-typed name can't become a spreadsheet formula; negative amounts stay numbers.
const formula = readCsv(toCsv([['=HYPERLINK("http://x","Pay")', '@SUM(A1)', '+1', '-80.00']]).toString('utf8').slice(1));
assert.deepEqual(formula[0], [`'=HYPERLINK("http://x","Pay")`, "'@SUM(A1)", "'+1", '-80.00']);

// Transactions: Accra date and time columns, signed amounts, and the undone column only for EXPORT ALL.
const txns = [
  { at: new Date('2026-10-19T09:05:00Z'), type: 'Sale', ref: '#1', details: 'jollof x2', amount: 60, party: 'Ama', method: 'MoMo', voided: null },
  { at: new Date('2026-10-19T10:00:00Z'), type: 'Expense', ref: '#2', details: 'gas', amount: -80, party: null, method: null, voided: new Date('2026-10-20T08:00:00Z') },
];
const plain = readCsv(transactionsCsv(txns, false).toString('utf8').slice(1));
assert.deepEqual(plain[1], ['2026-10-19', '09:05', 'Sale', '#1', 'jollof x2', 'Ama', 'MoMo', '60.00']);
assert.equal(plain[2][7], '-80.00', 'money out is negative');
const all = readCsv(transactionsCsv(txns, true).toString('utf8').slice(1));
assert.equal(all[0][8], 'Undone on');
assert.deepEqual([all[1][8], all[2][8]], ['', '2026-10-20']);

receiptPdf({
  shop: 'Mama Akos Kitchen', number: '231', at: new Date('2026-10-19T12:00:00Z'),
  lines: [{ what: '2 × jollof (large)', amount: 100 }, { what: 'kelewele', amount: 10 }],
  customer: 'Ama', method: 'MoMo', reference: 'SL-abc-123',
}).then((pdf: Buffer) => {
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-', 'receipt is a PDF');
  assert.equal((pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length, 1, 'fits on one page');
  console.log('ok - CSV export and receipt PDF');
});
