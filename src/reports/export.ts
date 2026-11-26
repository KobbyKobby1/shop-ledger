import { TIMEZONE } from '../commands/dates';
import { Summary, Transaction, moneyPaidOut, moneyReceived } from './summary';
import { Sheet, xlsx } from './xlsx';

const dateParts = (d: Date) => {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(d);
  const get = (t: string) => p.find((x) => x.type === t)!.value;
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour').replace(/^24/, '00')}:${get('minute')}` };
};

/** "0244 000 002" from a stored 233… number; others as +digits. */
const phone = (p: string | null) => {
  if (!p) return null;
  const local = p.startsWith('233') ? `0${p.slice(3)}` : `+${p}`;
  return local.length === 10 ? `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}` : local;
};

/**
 * EXPORT as an Excel workbook: Summary (the period's figures), Transactions
 * (every record, with a running filter and a total), Who owes you. Amounts are
 * real numbers formatted as money, so they add up and sort in any spreadsheet.
 * With `withVoided` (EXPORT ALL) the transactions get an "Undone on" column.
 */
export function recordsWorkbook(p: { shop: string; period: string; summary: Summary; txns: Transaction[]; withVoided: boolean }): Buffer {
  const { summary: s, txns } = p;
  const title = [p.shop, `${p.period} · amounts in GH₵ · from Shop Ledger`];

  const summarySheet: Sheet = {
    name: 'Summary',
    title,
    columns: [
      { header: 'Figure', width: 32 },
      { header: 'GH₵', width: 16, kind: 'money' },
    ],
    rows: [
      ['Sales', s.sales],
      ['  of which on credit', s.creditSales],
      ['Expenses', s.expenses],
      ['  of which bought on credit', s.creditExpenses],
      ['Sales minus expenses', s.sales - s.expenses],
      ['Money in (incl. debts repaid)', moneyReceived(s)],
      ['  debts repaid', s.repayments],
      ['Money out (incl. paid to suppliers)', moneyPaidOut(s)],
      ['  paid to suppliers', s.supplierPayments],
      ['Owed to you now', s.owedNow],
      ['You owe suppliers now', s.owingNow],
    ],
  };

  const columns: Sheet['columns'] = [
    { header: 'Date', width: 12 },
    { header: 'Time', width: 8 },
    { header: 'Type', width: 15 },
    { header: 'Ref', width: 8 },
    { header: 'Details', width: 40 },
    { header: 'Customer / supplier', width: 22 },
    { header: 'Payment', width: 12 },
    { header: 'Amount (GH₵)', width: 15, kind: 'money' },
  ];
  if (p.withVoided) columns.push({ header: 'Undone on', width: 12 });
  const txSheet: Sheet = {
    name: 'Transactions',
    title,
    columns,
    rows: txns.map((t) => {
      const { date, time } = dateParts(t.at);
      const row: (string | number | null)[] = [date, time, t.type, t.ref, t.details, t.party, t.method, t.amount];
      if (p.withVoided) row.push(t.voided ? dateParts(t.voided).date : null);
      return row;
    }),
    // Money in is positive, money out negative, so the total is the net. Undone rows aren't in it.
    totals: p.withVoided ? [] : [7],
  };

  const owedSheet: Sheet = {
    name: 'Who owes you',
    title: [p.shop, 'Customers who owe you right now, longest waiting first'],
    columns: [
      { header: 'Customer', width: 24 },
      { header: 'Phone', width: 15 },
      { header: 'Owes (GH₵)', width: 14, kind: 'money' },
      { header: 'Days waiting', width: 13, kind: 'number' },
    ],
    rows: s.debtors.map((d) => [d.name, phone(d.phone), d.balance, d.oldestUnpaidDays]),
    totals: [2],
  };

  return xlsx([summarySheet, txSheet, owedSheet]);
}
