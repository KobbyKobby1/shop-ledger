import { db } from '../db/pool';
import { totalOwed, totalOwing } from '../db/credit';
import { DayRange, TIMEZONE, addDays, isoDay, formatRange, today } from '../commands/dates';
import { attentionBlock, getExceptions } from './exceptions';
import { formatGHS } from '../commands/parser';

/** SQL condition: `column` falls within the range's days ($2 = first day, $3 = day after the last). */
const IN_RANGE = (column: string) =>
  `${column} >= ($2::date::timestamp AT TIME ZONE '${TIMEZONE}') AND ${column} < ($3::date::timestamp AT TIME ZONE '${TIMEZONE}')`;
const rangeParams = (businessId: number, range: DayRange) => [businessId, isoDay(range.from), isoDay(addDays(range.to, 1))];

export interface Summary {
  sales: number;
  salesCount: number;
  creditSales: number; // part of `sales` not paid at the time
  expenses: number;
  expensesCount: number;
  creditExpenses: number; // part of `expenses` bought on credit (bills), not paid yet
  repayments: number; // customer credit paid back during the period
  supplierPayments: number; // paid to suppliers during the period
  topProducts: { name: string; total: number; quantity: number }[];
  customers: number;
  deliveriesCompleted: number;
  /** The CLOSE cash count, for single-day summaries where the owner closed that day. */
  close: { counted: number; expected: number } | null;
  // As of now, not limited to the period:
  owedNow: number;
  owingNow: number;
  pendingDeliveries: number;
  /** What needs attention now; only for ranges ending today (it's about now, not the past). */
  exceptions: string[] | null;
}

export async function getSummary(businessId: number, range: DayRange): Promise<Summary> {
  const params = rangeParams(businessId, range);
  const singleDay = isoDay(range.from) === isoDay(range.to);
  const endsToday = isoDay(range.to) === isoDay(today());
  const [sales, expenses, repayments, payouts, top, deliveries, pending, owedNow, owingNow, close, exceptions] = await Promise.all([
    db.query<{ total: string; count: string; credit: string; customers: string }>(
      `SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count,
              COALESCE(SUM(amount) FILTER (WHERE lower(payment_method) = 'credit'), 0) AS credit,
              COUNT(DISTINCT customer_id) AS customers
       FROM sales WHERE business_id = $1 AND voided_at IS NULL AND ${IN_RANGE('created_at')}`,
      params
    ),
    db.query<{ total: string; count: string; credit: string }>(
      `SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count,
              COALESCE(SUM(amount) FILTER (WHERE on_credit), 0) AS credit
       FROM expenses WHERE business_id = $1 AND voided_at IS NULL AND ${IN_RANGE('created_at')}`,
      params
    ),
    db.query<{ total: string }>(
      `SELECT COALESCE(SUM(amount), 0) AS total FROM credit_payments WHERE business_id = $1 AND voided_at IS NULL AND ${IN_RANGE('created_at')}`,
      params
    ),
    db.query<{ total: string }>(
      `SELECT COALESCE(SUM(amount), 0) AS total FROM supplier_payments WHERE business_id = $1 AND voided_at IS NULL AND ${IN_RANGE('created_at')}`,
      params
    ),
    // By product row, not typed text, so "fried rice" and "Fried Rice" are one product.
    db.query<{ name: string; total: string; quantity: string }>(
      `SELECT COALESCE(p.name, s.product_name_raw) AS name, SUM(s.amount) AS total, SUM(COALESCE(s.quantity, 1)) AS quantity
       FROM sales s LEFT JOIN products p ON p.id = s.product_id
       WHERE s.business_id = $1 AND s.voided_at IS NULL AND ${IN_RANGE('s.created_at')}
       GROUP BY 1 ORDER BY 2 DESC LIMIT 3`,
      params
    ),
    db.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM deliveries WHERE business_id = $1 AND voided_at IS NULL AND status = 'completed' AND ${IN_RANGE('completed_at')}`,
      params
    ),
    db.query<{ count: string }>(`SELECT COUNT(*) AS count FROM deliveries WHERE business_id = $1 AND voided_at IS NULL AND status = 'pending'`, [
      businessId,
    ]),
    totalOwed(businessId),
    totalOwing(businessId),
    singleDay
      ? db.query<{ counted: string; expected: string }>(
          'SELECT counted, expected FROM daily_closes WHERE business_id = $1 AND day = $2::date',
          [businessId, isoDay(range.from)]
        )
      : null,
    endsToday ? getExceptions(businessId) : null,
  ]);

  return {
    sales: parseFloat(sales.rows[0].total),
    salesCount: Number(sales.rows[0].count),
    creditSales: parseFloat(sales.rows[0].credit),
    customers: Number(sales.rows[0].customers),
    expenses: parseFloat(expenses.rows[0].total),
    expensesCount: Number(expenses.rows[0].count),
    creditExpenses: parseFloat(expenses.rows[0].credit),
    repayments: parseFloat(repayments.rows[0].total),
    supplierPayments: parseFloat(payouts.rows[0].total),
    topProducts: top.rows.map((r) => ({ name: r.name, total: parseFloat(r.total), quantity: parseFloat(r.quantity) })),
    deliveriesCompleted: Number(deliveries.rows[0].count),
    close: close?.rows[0]
      ? { counted: parseFloat(close.rows[0].counted), expected: parseFloat(close.rows[0].expected) }
      : null,
    owedNow,
    owingNow,
    pendingDeliveries: Number(pending.rows[0].count),
    exceptions,
  };
}

/** Money that actually came in: sales paid at the time, plus customer credit paid back. */
export const moneyReceived = (s: Summary) => s.sales - s.creditSales + s.repayments;
/** Money that actually went out: expenses paid at the time, plus payments to suppliers. */
export const moneyPaidOut = (s: Summary) => s.expenses - s.creditExpenses + s.supplierPayments;

/** "✅ Balanced" / "⚠️ Short by GHS 50.00" / "⚠️ Over by GHS 20.00" */
export function closeVerdict(counted: number, expected: number): string {
  const diff = Math.round((counted - expected) * 100) / 100;
  if (diff === 0) return '✅ It balances. Well done!';
  return diff < 0 ? `⚠️ You're short by ${formatGHS(-diff)}.` : `⚠️ You have ${formatGHS(diff)} more than expected.`;
}

/** One line for a report: "balanced ✅" or "GHS 440.00 over ⚠️ (counted 820.00, expected 380.00)". */
function shortVerdict(counted: number, expected: number): string {
  const diff = Math.round((counted - expected) * 100) / 100;
  if (diff === 0) return `balanced ✅`;
  return `${formatGHS(Math.abs(diff))} ${diff < 0 ? 'short' : 'over'} ⚠️ (counted ${formatGHS(counted)})`;
}

/** The WhatsApp text for a summary. */
export function summaryText(businessName: string, range: DayRange, s: Summary): string {
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const top = s.topProducts.map((p, i) => `${i + 1}. ${p.name}: ${formatGHS(p.total)} (${p.quantity} sold)`);
  const anyCredit = s.creditSales > 0 || s.repayments > 0 || s.creditExpenses > 0 || s.supplierPayments > 0;
  const owed = s.owedNow > 0 ? `customers owe you ${formatGHS(s.owedNow)}` : 'nobody owes you';
  const owing = s.owingNow > 0 ? `, you owe suppliers ${formatGHS(s.owingNow)}` : '';
  const waiting = s.pendingDeliveries > 0 ? `, ${plural(s.pendingDeliveries, 'delivery', 'deliveries')} waiting` : '';
  // The dates after the title, unless the label already is the dates (custom ranges).
  const dates = formatRange(range.from, range.to) === range.label ? '' : ` (${formatRange(range.from, range.to)})`;
  return [
    `📊 *${businessName}: ${range.label}*${dates}`,
    s.exceptions ? `\n${attentionBlock(s.exceptions)}` : null,
    '',
    s.salesCount || s.expensesCount
      ? `💰 Sales: *${formatGHS(s.sales)}* (${plural(s.salesCount, 'sale', 'sales')})`
      : 'No sales or expenses recorded yet for this period.',
    s.creditSales > 0 ? `     ${formatGHS(s.creditSales)} of it on credit` : null,
    s.expensesCount ? `🧾 Expenses: ${formatGHS(s.expenses)} (${s.expensesCount})` : null,
    s.creditExpenses > 0 ? `     ${formatGHS(s.creditExpenses)} of it bought on credit` : null,
    s.salesCount || s.expensesCount ? `📈 Sales minus expenses: *${formatGHS(s.sales - s.expenses)}*` : null,
    anyCredit
      ? `\n💵 Money in: ${formatGHS(moneyReceived(s))}${s.repayments > 0 ? ` (incl. ${formatGHS(s.repayments)} debts repaid)` : ''}`
      : null,
    anyCredit
      ? `💸 Money out: ${formatGHS(moneyPaidOut(s))}${s.supplierPayments > 0 ? ` (incl. ${formatGHS(s.supplierPayments)} to suppliers)` : ''}`
      : null,
    s.close
      ? `🧮 Cash check: ${shortVerdict(s.close.counted, s.close.expected)}`
      : null,
    top.length ? `\n🏆 *Best sellers*\n${top.join('\n')}` : null,
    s.customers > 0 || s.deliveriesCompleted > 0
      ? `\n${[s.customers > 0 ? `👥 ${plural(s.customers, 'customer', 'customers')} served` : null, s.deliveriesCompleted > 0 ? `🛵 ${plural(s.deliveriesCompleted, 'delivery', 'deliveries')} done` : null].filter(Boolean).join(' · ')}`
      : null,
    '',
    `Right now: ${owed}${owing}${waiting}.`,
  ]
    .filter((line) => line !== null)
    .join('\n');
}

export interface Transaction {
  at: Date;
  type: 'Sale' | 'Sale (credit)' | 'Expense' | 'Bill (credit)' | 'Repayment' | 'Paid supplier';
  ref: string;
  details: string;
  amount: number; // money going out is negative
  party: string | null; // customer or supplier
  method: string | null; // how it was paid (sales)
  voided: Date | null; // when it was undone or replaced (only with includeVoided)
}

/**
 * Every sale, expense, bill and payment (either direction) in the range, oldest
 * first. `includeVoided` adds undone/replaced records too (EXPORT ALL), marked.
 */
export async function getTransactions(businessId: number, range: DayRange, opts = { includeVoided: false }): Promise<Transaction[]> {
  const params = [...rangeParams(businessId, range), opts.includeVoided];
  const [sales, expenses, repayments, payouts] = await Promise.all([
    db.query<{ id: string; created_at: Date; product: string; size: string | null; quantity: string | null; customer: string | null; payment: string | null; amount: string; voided_at: Date | null }>(
      `SELECT s.id, s.created_at, s.voided_at, COALESCE(p.name, s.product_name_raw) AS product, s.price_label AS size, s.quantity,
              c.name AS customer, s.payment_method AS payment, s.amount
       FROM sales s LEFT JOIN products p ON p.id = s.product_id LEFT JOIN customers c ON c.id = s.customer_id
       WHERE s.business_id = $1 AND (s.voided_at IS NULL OR $4::boolean) AND ${IN_RANGE('s.created_at')}`,
      params
    ),
    db.query<{ id: string; created_at: Date; description: string; amount: string; on_credit: boolean; supplier: string | null; voided_at: Date | null }>(
      `SELECT e.id, e.created_at, e.voided_at, e.description, e.amount, e.on_credit, su.name AS supplier
       FROM expenses e LEFT JOIN suppliers su ON su.id = e.supplier_id
       WHERE e.business_id = $1 AND (e.voided_at IS NULL OR $4::boolean) AND ${IN_RANGE('e.created_at')}`,
      params
    ),
    db.query<{ id: string; created_at: Date; customer: string; amount: string; voided_at: Date | null }>(
      `SELECT p.id, p.created_at, p.voided_at, c.name AS customer, p.amount
       FROM credit_payments p JOIN customers c ON c.id = p.customer_id
       WHERE p.business_id = $1 AND (p.voided_at IS NULL OR $4::boolean) AND ${IN_RANGE('p.created_at')}`,
      params
    ),
    db.query<{ id: string; created_at: Date; supplier: string; amount: string; voided_at: Date | null }>(
      `SELECT p.id, p.created_at, p.voided_at, s.name AS supplier, p.amount
       FROM supplier_payments p JOIN suppliers s ON s.id = p.supplier_id
       WHERE p.business_id = $1 AND (p.voided_at IS NULL OR $4::boolean) AND ${IN_RANGE('p.created_at')}`,
      params
    ),
  ]);

  const all: Transaction[] = [
    ...sales.rows.map((r) => {
      const qty = r.quantity !== null && parseFloat(r.quantity) !== 1 ? ` x${parseFloat(r.quantity)}` : '';
      const credit = r.payment?.toLowerCase() === 'credit';
      return {
        at: r.created_at,
        type: credit ? ('Sale (credit)' as const) : ('Sale' as const),
        ref: `#${r.id}`,
        details: [`${r.product}${r.size ? ` (${r.size})` : ''}${qty}`, r.customer, credit ? null : r.payment]
          .filter(Boolean)
          .join(' · '),
        amount: parseFloat(r.amount),
        party: r.customer,
        method: credit ? 'Credit' : r.payment,
        voided: r.voided_at,
      };
    }),
    ...expenses.rows.map((r) => ({
      at: r.created_at,
      type: r.on_credit ? ('Bill (credit)' as const) : ('Expense' as const),
      ref: `#${r.id}`,
      details: r.on_credit && r.supplier ? `${r.description} · ${r.supplier}` : r.description,
      amount: -parseFloat(r.amount),
      party: r.supplier,
      method: r.on_credit ? 'Credit' : null,
      voided: r.voided_at,
    })),
    ...repayments.rows.map((r) => ({
      at: r.created_at,
      type: 'Repayment' as const,
      ref: `#${r.id}`,
      details: `from ${r.customer}`,
      amount: parseFloat(r.amount),
      party: r.customer,
      method: null,
      voided: r.voided_at,
    })),
    ...payouts.rows.map((r) => ({
      at: r.created_at,
      type: 'Paid supplier' as const,
      ref: `#${r.id}`,
      details: `to ${r.supplier}`,
      amount: -parseFloat(r.amount),
      party: r.supplier,
      method: null,
      voided: r.voided_at,
    })),
  ];
  return all.sort((a, b) => a.at.getTime() - b.at.getTime());
}
