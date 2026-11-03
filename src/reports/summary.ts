import { db } from '../db/pool';
import { totalOwing, listDebtorsWithAge, ageText, AgedBalance } from '../db/credit';
import { DayRange, TIMEZONE, addDays, isoDay, formatRange, today } from '../commands/dates';
import { attentionBlock, getExceptions } from './exceptions';
import { formatGHS, internationalPhone } from '../commands/parser';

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
  /** Customers who owe now, longest waiting first. */
  debtors: (AgedBalance & { phone: string | null })[];
  owingNow: number;
  pendingDeliveries: number;
  /** What needs attention now; only for ranges ending today (it's about now, not the past). */
  exceptions: string[] | null;
}

async function withPhones(businessId: number, debtors: AgedBalance[]) {
  if (!debtors.length) return [];
  const { rows } = await db.query<{ id: string; phone: string | null }>(
    'SELECT id, phone FROM customers WHERE business_id = $1 AND id = ANY($2::bigint[])',
    [businessId, debtors.map((d) => d.id)]
  );
  const phones = new Map(rows.map((r) => [Number(r.id), r.phone]));
  return debtors.map((d) => ({ ...d, phone: phones.get(d.id) ?? null }));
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
    listDebtorsWithAge(businessId),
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
    owedNow: Math.round(owedNow.reduce((sum, d) => sum + d.balance, 0) * 100) / 100,
    debtors: await withPhones(businessId, owedNow),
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

/** "0244 000 001" from a stored phone (233… or 0…), or null. */
function localPhone(phone: string | null): string | null {
  const intl = phone ? internationalPhone(phone) : null;
  if (!intl) return null;
  const local = intl.startsWith('233') ? `0${intl.slice(3)}` : `+${intl}`;
  return local.length === 10 ? `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}` : local;
}

const amount = (n: number) => formatGHS(n).replace('GHS ', '');

/**
 * Label/amount rows in a WhatsApp monospace block, so the money lines up like
 * a printed statement. Kept narrow (~30 characters) to fit small phones.
 */
function moneyTable(rows: ([string, number] | null)[]): string {
  const live = rows.filter((r): r is [string, number] => r !== null);
  const labelWidth = Math.max(...live.map(([l]) => l.length));
  const amountWidth = Math.max(...live.map(([, n]) => amount(n).length));
  return ['```', ...live.map(([l, n]) => `${l.padEnd(labelWidth)}  ${amount(n).padStart(amountWidth)}`), '```'].join('\n');
}

/** The WhatsApp text for a summary: plain, aligned and easy to scan; ⚠️ only where action is needed. */
export function summaryText(businessName: string, range: DayRange, s: Summary): string {
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const anyCredit = s.creditSales > 0 || s.repayments > 0 || s.creditExpenses > 0 || s.supplierPayments > 0;
  const anything = s.salesCount > 0 || s.expensesCount > 0 || anyCredit;
  // The dates under the title, unless the label already is the dates (custom ranges).
  const dates = formatRange(range.from, range.to) === range.label ? null : formatRange(range.from, range.to);
  const diff = s.close ? Math.round((s.close.counted - s.close.expected) * 100) / 100 : 0;
  const shownDebtors = s.debtors.slice(0, 10);

  // Name and amount on one line, phone and how long under it, all aligned.
  const debtorRows = shownDebtors.map((d) => {
    const age = d.oldestUnpaidDays === 0 ? 'since today' : `${ageText(d.oldestUnpaidDays)} ago`;
    return [d.name.slice(0, 16), amount(d.balance), localPhone(d.phone) ?? 'no number', age];
  });
  const nameWidth = Math.max(0, ...debtorRows.map(([n, , p]) => Math.max(n.length, p.length + 2)));
  const debtWidth = Math.max(0, ...debtorRows.map(([, a, , g]) => Math.max(a.length, g.length)));
  const debtorTable = ['```', ...debtorRows.map(([n, a, p, g]) => `${n.padEnd(nameWidth)}  ${a.padStart(debtWidth)}\n  ${p.padEnd(nameWidth - 2)}  ${g.padStart(debtWidth)}`), '```'].join('\n');

  return [
    `*${businessName}*`,
    [range.label, dates].filter(Boolean).join(', '),
    s.exceptions?.length ? `\n${attentionBlock(s.exceptions)}` : null,
    '',
    anything ? '*Money* (GHS)' : null,
    anything
      ? moneyTable([
          [`Sales (${s.salesCount})`, s.sales],
          s.creditSales > 0 ? ['  on credit', s.creditSales] : null,
          [`Expenses (${s.expensesCount})`, s.expenses],
          s.creditExpenses > 0 ? ['  on credit', s.creditExpenses] : null,
          ['Sales - expenses', s.sales - s.expenses],
          anyCredit ? ['Money in', moneyReceived(s)] : null,
          s.repayments > 0 ? ['  debts repaid', s.repayments] : null,
          anyCredit ? ['Money out', moneyPaidOut(s)] : null,
          s.supplierPayments > 0 ? ['  to suppliers', s.supplierPayments] : null,
        ])
      : 'No sales or expenses recorded for this period.',
    s.close
      ? diff === 0
        ? `Cash check: balanced (counted ${formatGHS(s.close.counted)}).`
        : `⚠️ Cash check: ${formatGHS(Math.abs(diff))} ${diff < 0 ? 'short' : 'over'} (counted ${formatGHS(s.close.counted)}, expected ${formatGHS(s.close.expected)}).`
      : null,
    s.customers > 0 || s.deliveriesCompleted > 0
      ? '\n' + [s.customers > 0 ? plural(s.customers, 'customer', 'customers') + ' served' : null, s.deliveriesCompleted > 0 ? plural(s.deliveriesCompleted, 'delivery', 'deliveries') + ' done' : null]
          .filter(Boolean)
          .join(' · ')
      : null,
    s.topProducts.length
      ? `\n*Best sellers*\n${s.topProducts.map((p, i) => `${i + 1}. ${p.name}: ${formatGHS(p.total)} (${p.quantity} sold)`).join('\n')}`
      : null,
    '',
    s.debtors.length
      ? [
          `*Who owes you* (GHS)`,
          `${plural(s.debtors.length, 'customer owes', 'customers owe')} you ${formatGHS(s.owedNow)} in total.`,
          debtorTable,
          s.debtors.length > shownDebtors.length ? `…and ${s.debtors.length - shownDebtors.length} more. Send OWED for everyone.` : null,
        ]
          .filter(Boolean)
          .join('\n')
      : 'Nobody owes you money right now.',
    s.owingNow > 0 ? `\nYou owe suppliers ${formatGHS(s.owingNow)}. Send OWING for details.` : null,
    s.pendingDeliveries > 0 ? `${plural(s.pendingDeliveries, 'delivery', 'deliveries')} still to be made.` : null,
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
