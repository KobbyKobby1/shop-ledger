import { db } from '../db/pool';
import { totalOwed } from '../db/credit';
import { DayRange, TIMEZONE, addDays, isoDay, formatRange } from '../commands/dates';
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
  repayments: number; // credit paid back during the period
  topProducts: { name: string; total: number; quantity: number }[];
  customers: number;
  deliveriesCompleted: number;
  // As of now, not limited to the period:
  owedNow: number;
  pendingDeliveries: number;
}

export async function getSummary(businessId: number, range: DayRange): Promise<Summary> {
  const params = rangeParams(businessId, range);
  const [sales, expenses, repayments, top, deliveries, pending, owedNow] = await Promise.all([
    db.query<{ total: string; count: string; credit: string; customers: string }>(
      `SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count,
              COALESCE(SUM(amount) FILTER (WHERE lower(payment_method) = 'credit'), 0) AS credit,
              COUNT(DISTINCT customer_id) AS customers
       FROM sales WHERE business_id = $1 AND ${IN_RANGE('created_at')}`,
      params
    ),
    db.query<{ total: string; count: string }>(
      `SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count
       FROM expenses WHERE business_id = $1 AND ${IN_RANGE('created_at')}`,
      params
    ),
    db.query<{ total: string }>(
      `SELECT COALESCE(SUM(amount), 0) AS total FROM credit_payments WHERE business_id = $1 AND ${IN_RANGE('created_at')}`,
      params
    ),
    // By product row, not typed text, so "fried rice" and "Fried Rice" are one product.
    db.query<{ name: string; total: string; quantity: string }>(
      `SELECT COALESCE(p.name, s.product_name_raw) AS name, SUM(s.amount) AS total, SUM(COALESCE(s.quantity, 1)) AS quantity
       FROM sales s LEFT JOIN products p ON p.id = s.product_id
       WHERE s.business_id = $1 AND ${IN_RANGE('s.created_at')}
       GROUP BY 1 ORDER BY 2 DESC LIMIT 3`,
      params
    ),
    db.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM deliveries WHERE business_id = $1 AND status = 'completed' AND ${IN_RANGE('completed_at')}`,
      params
    ),
    db.query<{ count: string }>(`SELECT COUNT(*) AS count FROM deliveries WHERE business_id = $1 AND status = 'pending'`, [
      businessId,
    ]),
    totalOwed(businessId),
  ]);

  return {
    sales: parseFloat(sales.rows[0].total),
    salesCount: Number(sales.rows[0].count),
    creditSales: parseFloat(sales.rows[0].credit),
    customers: Number(sales.rows[0].customers),
    expenses: parseFloat(expenses.rows[0].total),
    expensesCount: Number(expenses.rows[0].count),
    repayments: parseFloat(repayments.rows[0].total),
    topProducts: top.rows.map((r) => ({ name: r.name, total: parseFloat(r.total), quantity: parseFloat(r.quantity) })),
    deliveriesCompleted: Number(deliveries.rows[0].count),
    owedNow,
    pendingDeliveries: Number(pending.rows[0].count),
  };
}

/** Money that actually came in: sales paid at the time, plus credit paid back. */
export const moneyReceived = (s: Summary) => s.sales - s.creditSales + s.repayments;

/** The WhatsApp text for a summary. */
export function summaryText(businessName: string, range: DayRange, s: Summary): string {
  const top = s.topProducts.map((p, i) => `${i + 1}. ${p.name} — ${formatGHS(p.total)} (${p.quantity})`);
  return [
    `${businessName.toUpperCase()} — ${range.label.toUpperCase()}`,
    // The dates under the title, unless the label already is the dates (custom ranges).
    formatRange(range.from, range.to) === range.label ? null : formatRange(range.from, range.to),
    '',
    `Sales: ${formatGHS(s.sales)} (${s.salesCount})`,
    s.creditSales > 0 ? `  of which on credit: ${formatGHS(s.creditSales)}` : null,
    `Expenses: ${formatGHS(s.expenses)} (${s.expensesCount})`,
    `Sales minus expenses: ${formatGHS(s.sales - s.expenses)}`,
    s.creditSales > 0 || s.repayments > 0 ? `Money received: ${formatGHS(moneyReceived(s))}` : null,
    s.repayments > 0 ? `  incl. credit repaid: ${formatGHS(s.repayments)}` : null,
    top.length ? `\nTop products:\n${top.join('\n')}` : null,
    s.customers > 0 ? `Customers served: ${s.customers}` : null,
    s.deliveriesCompleted > 0 ? `Deliveries completed: ${s.deliveriesCompleted}` : null,
    '',
    `Right now: ${s.owedNow > 0 ? `owed to you ${formatGHS(s.owedNow)}` : 'nobody owes you'} · ${s.pendingDeliveries} deliveries pending`,
  ]
    .filter((line) => line !== null)
    .join('\n');
}

export interface Transaction {
  at: Date;
  type: 'Sale' | 'Sale (credit)' | 'Expense' | 'Repayment';
  ref: string;
  details: string;
  amount: number; // expenses negative
}

/** Every sale, expense and credit repayment in the range, oldest first. */
export async function getTransactions(businessId: number, range: DayRange): Promise<Transaction[]> {
  const params = rangeParams(businessId, range);
  const [sales, expenses, repayments] = await Promise.all([
    db.query<{ id: string; created_at: Date; product: string; quantity: string | null; customer: string | null; payment: string | null; amount: string }>(
      `SELECT s.id, s.created_at, COALESCE(p.name, s.product_name_raw) AS product, s.quantity,
              c.name AS customer, s.payment_method AS payment, s.amount
       FROM sales s LEFT JOIN products p ON p.id = s.product_id LEFT JOIN customers c ON c.id = s.customer_id
       WHERE s.business_id = $1 AND ${IN_RANGE('s.created_at')}`,
      params
    ),
    db.query<{ id: string; created_at: Date; description: string; amount: string }>(
      `SELECT id, created_at, description, amount FROM expenses WHERE business_id = $1 AND ${IN_RANGE('created_at')}`,
      params
    ),
    db.query<{ id: string; created_at: Date; customer: string; amount: string }>(
      `SELECT p.id, p.created_at, c.name AS customer, p.amount
       FROM credit_payments p JOIN customers c ON c.id = p.customer_id
       WHERE p.business_id = $1 AND ${IN_RANGE('p.created_at')}`,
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
        details: [`${r.product}${qty}`, r.customer, credit ? null : r.payment].filter(Boolean).join(' · '),
        amount: parseFloat(r.amount),
      };
    }),
    ...expenses.rows.map((r) => ({
      at: r.created_at,
      type: 'Expense' as const,
      ref: `#${r.id}`,
      details: r.description,
      amount: -parseFloat(r.amount),
    })),
    ...repayments.rows.map((r) => ({
      at: r.created_at,
      type: 'Repayment' as const,
      ref: `#${r.id}`,
      details: `from ${r.customer}`,
      amount: parseFloat(r.amount),
    })),
  ];
  return all.sort((a, b) => a.at.getTime() - b.at.getTime());
}
