import { TIMEZONE } from '../commands/dates';
import { Transaction } from './summary';

/**
 * One CSV field: quoted when it holds a comma, quote or line break (quotes
 * doubled). Names can come from customers (the payment page), so text that a
 * spreadsheet would run as a formula (=, +, -, @, tab, CR first) gets a leading
 * apostrophe; plain numbers like -80.00 are left as numbers.
 */
const field = (v: string | number | null) => {
  let s = v === null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * A CSV file as Excel and Google Sheets expect it: a UTF-8 byte-order mark (so
 * Excel reads "₵", "ɛ" and accented names correctly), CRLF line ends.
 */
export function toCsv(rows: (string | number | null)[][]): Buffer {
  return Buffer.from('﻿' + rows.map((r) => r.map(field).join(',')).join('\r\n') + '\r\n', 'utf8');
}

const dateParts = (d: Date) => {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(d);
  const get = (t: string) => p.find((x) => x.type === t)!.value;
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour').replace(/^24/, '00')}:${get('minute')}` };
};

/** Every transaction as a spreadsheet row. With `withVoided`, a last column says when a record was undone. */
export function transactionsCsv(txns: Transaction[], withVoided: boolean): Buffer {
  const header = ['Date', 'Time', 'Type', 'Ref', 'Details', 'Customer / supplier', 'Payment', 'Amount (GHS)'];
  if (withVoided) header.push('Undone on');
  return toCsv([
    header,
    ...txns.map((t) => {
      const { date, time } = dateParts(t.at);
      const row: (string | number | null)[] = [date, time, t.type, t.ref, t.details, t.party, t.method, t.amount.toFixed(2)];
      if (withVoided) row.push(t.voided ? dateParts(t.voided).date : null);
      return row;
    }),
  ]);
}
