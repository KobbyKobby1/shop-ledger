import { DayRange, isoDay, parseDateRange, parsePeriod, periodRange, today } from '../dates';
import { getSummary, getTransactions, summaryText } from '../../reports/summary';
import { statementPdf } from '../../reports/statement-pdf';
import { recordsWorkbook } from '../../reports/export';
import { XLSX_MIME } from '../../reports/xlsx';
import { CommandHandler, Reply, ReplyOption } from '../types';

// Tapping a row sends its id, which REPORT / STATEMENT then read.
const REPORT_MENU: ReplyOption[] = [
  { id: 'REPORT TODAY', title: 'Today' },
  { id: 'REPORT YESTERDAY', title: 'Yesterday' },
  { id: 'REPORT WEEK', title: 'This week' },
  { id: 'REPORT LAST WEEK', title: 'Last week' },
  { id: 'REPORT MONTH', title: 'This month' },
  { id: 'REPORT LAST MONTH', title: 'Last month' },
  { id: 'REPORT QUARTER', title: 'This quarter' },
  { id: 'REPORT HALF', title: 'This half-year' },
  { id: 'REPORT YEAR', title: 'This year' },
  { id: 'STATEMENT MONTH', title: 'Statement (this month)', description: 'PDF with every transaction' },
];

const FORMATS = `REPORT (today), REPORT YESTERDAY
REPORT WEEK / MONTH / QUARTER / HALF / YEAR
REPORT LAST MONTH (or LAST WEEK, LAST YEAR...)
REPORT 1/9 - 30/9 (any dates, day/month)
STATEMENT 1/9/2026 - 30/9/2026 (totals + PDF of every transaction)
Dates can also be: sep 2026, jan - mar 2026, 2025, 1 sep - today`;

/** "month", "last quarter", "1/9 - 30/9", "sep 2026"... -> a date range, or null. */
function readRange(text: string): DayRange | null {
  const now = today();
  const period = parsePeriod(text);
  return period ? periodRange(period.period, period.previous, now) : parseDateRange(text, now);
}

/** "STATEMENT 1/9/2026 - 30/9/2026" for the same range, for the PDF button. */
const statementCommand = (r: DayRange) => `STATEMENT ${r.from.d}/${r.from.m}/${r.from.y} - ${r.to.d}/${r.to.m}/${r.to.y}`;

/**
 * REPORT [period | dates]  -> totals for today, a period, or any date range
 * REPORT MENU              -> pick a period from a list
 */
export const handleReport: CommandHandler = async (business, rest) => {
  if (rest.trim().toUpperCase() === 'MENU') {
    return { text: `Which report?\n\nOr type it:\n${FORMATS}`, options: REPORT_MENU };
  }
  const range = readRange(rest);
  if (!range) return { text: `Couldn't read that period or date range. Try:\n${FORMATS}`, options: REPORT_MENU };

  const summary = await getSummary(business.id, range);
  return {
    text: summaryText(business.name, range, summary),
    options: [{ id: statementCommand(range), title: 'Get PDF statement' }],
  };
};

/**
 * STATEMENT [period | dates]  -> totals in the chat plus a PDF listing every
 * sale, expense and credit repayment. Defaults to this month.
 */
export const handleStatement: CommandHandler = async (business, rest): Promise<Reply> => {
  const range = readRange(rest.trim() || 'month');
  if (!range) return { text: `Couldn't read those dates. Try:\n${FORMATS}`, options: REPORT_MENU };

  const [summary, transactions] = await Promise.all([getSummary(business.id, range), getTransactions(business.id, range)]);
  const pdf = await statementPdf(business.name, range, summary, transactions);
  const slug = business.name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'statement';
  return {
    text: `${summaryText(business.name, range, summary)}\n\nYour full statement (${transactions.length} ${transactions.length === 1 ? 'transaction' : 'transactions'}) is in the file below.`,
    document: {
      filename: `${slug}-statement-${isoDay(range.from)}-to-${isoDay(range.to)}.pdf`,
      data: pdf,
      caption: `${business.name} statement, ${range.label}`,
    },
  };
};

const fileSlug = (name: string) => name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'shop';

/**
 * EXPORT [period | dates]  -> every transaction as a CSV file (Excel, Google
 *     Sheets, a bookkeeper). Defaults to this month.
 * EXPORT ALL               -> everything ever recorded, including undone and
 *     replaced records, with the day they were undone.
 */
export const handleExport: CommandHandler = async (business, rest): Promise<Reply | string> => {
  const all = /^all$/i.test(rest.trim());
  const range: DayRange | null = all
    ? { from: { y: 2000, m: 1, d: 1 }, to: today(), label: 'Everything' }
    : readRange(rest.trim() || 'month');
  if (!range) return { text: `Couldn't read those dates. Try:\nEXPORT MONTH, EXPORT LAST MONTH, EXPORT 1/9 - 30/9, EXPORT ALL`, options: REPORT_MENU };

  const [txns, summary] = await Promise.all([getTransactions(business.id, range, { includeVoided: all }), getSummary(business.id, range)]);
  if (!txns.length) return `No transactions ${all ? 'yet' : `for ${/^(This|Last|Today|Yesterday)/.test(range.label) ? range.label.toLowerCase() : range.label}`}.`;
  const name = all ? `${fileSlug(business.name)}-all-records.xlsx` : `${fileSlug(business.name)}-${isoDay(range.from)}-to-${isoDay(range.to)}.xlsx`;
  const undone = all ? txns.filter((t) => t.voided).length : 0;
  return {
    text: [
      `Here's your Excel file for ${all ? 'all your records' : /^(This|Last)/.test(range.label) ? range.label.toLowerCase() : range.label}: a summary, all ${txns.length} transactions and who owes you, on separate sheets. It opens in Excel, Google Sheets or WPS.`,
      all && undone ? `${undone} of them were undone or replaced; the last column says when.` : null,
    ]
      .filter(Boolean)
      .join('\n'),
    document: {
      filename: name,
      data: recordsWorkbook({ shop: business.name, period: range.label, summary, txns, withVoided: all }),
      caption: `${business.name}: ${range.label}`,
      mimeType: XLSX_MIME,
    },
  };
};
