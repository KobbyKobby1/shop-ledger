import { DayRange, isoDay, parseDateRange, parsePeriod, periodRange, today } from '../dates';
import { getSummary, getTransactions, summaryText } from '../../reports/summary';
import { statementPdf } from '../../reports/statement-pdf';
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
    text: `${summaryText(business.name, range, summary)}\n\n📄 Full statement (${transactions.length} transactions) attached below.`,
    document: {
      filename: `${slug}-statement-${isoDay(range.from)}-to-${isoDay(range.to)}.pdf`,
      data: pdf,
      caption: `${business.name} statement, ${range.label}`,
    },
  };
};
