import { db } from './pool';

// Payment words that mean "the customer will pay later". Sales using any of
// them are saved with payment_method "Credit", which is all BALANCES_SQL matches.
export const CREDIT_WORDS = new Set(['credit', 'owe', 'owes', 'owing', 'later', 'pay later', 'debt']);

export function isCreditPayment(paymentMethod: string | undefined | null): boolean {
  return CREDIT_WORDS.has(paymentMethod?.trim().toLowerCase().replace(/\s+/g, ' ') ?? '');
}

// Balance = credit sales minus repayments, computed fresh so it can never drift.
// ponytail: recomputed per query; fine for one shop's customers, add a stored balance if it ever gets slow.
const BALANCES_SQL = `
  SELECT c.id, c.name, (
    COALESCE((SELECT SUM(s.amount) FROM sales s
              WHERE s.customer_id = c.id AND s.voided_at IS NULL AND lower(trim(s.payment_method)) = 'credit'), 0)
    - COALESCE((SELECT SUM(p.amount) FROM credit_payments p WHERE p.customer_id = c.id AND p.voided_at IS NULL), 0)
  ) AS balance
  FROM customers c
  WHERE c.business_id = $1`;

export async function getBalance(businessId: number, customerId: number): Promise<number> {
  const { rows } = await db.query<{ balance: string }>(
    `SELECT balance FROM (${BALANCES_SQL}) b WHERE id = $2`,
    [businessId, customerId]
  );
  return rows[0] ? parseFloat(rows[0].balance) : 0;
}

/** Sum of everything customers currently owe (overpayments don't offset it). */
export async function totalOwed(businessId: number): Promise<number> {
  const { rows } = await db.query<{ total: string }>(
    `SELECT COALESCE(SUM(balance), 0) AS total FROM (${BALANCES_SQL}) b WHERE balance > 0`,
    [businessId]
  );
  return parseFloat(rows[0].total);
}

/** Customers who currently owe money, biggest debt first. */
export async function listDebtors(businessId: number): Promise<{ name: string; balance: number }[]> {
  const { rows } = await db.query<{ name: string; balance: string }>(
    `SELECT name, balance FROM (${BALANCES_SQL}) b WHERE balance > 0 ORDER BY balance DESC, name`,
    [businessId]
  );
  return rows.map((r) => ({ name: r.name, balance: parseFloat(r.balance) }));
}

// Payables, the mirror image: what the business owes each supplier =
// purchases on credit (expenses with on_credit) minus payments made to them.
const PAYABLES_SQL = `
  SELECT s.id, s.name, (
    COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.supplier_id = s.id AND e.on_credit AND e.voided_at IS NULL), 0)
    - COALESCE((SELECT SUM(p.amount) FROM supplier_payments p WHERE p.supplier_id = s.id AND p.voided_at IS NULL), 0)
  ) AS balance
  FROM suppliers s
  WHERE s.business_id = $1`;

export async function getSupplierBalance(businessId: number, supplierId: number): Promise<number> {
  const { rows } = await db.query<{ balance: string }>(
    `SELECT balance FROM (${PAYABLES_SQL}) b WHERE id = $2`,
    [businessId, supplierId]
  );
  return rows[0] ? parseFloat(rows[0].balance) : 0;
}

/** Sum of everything the business currently owes suppliers. */
export async function totalOwing(businessId: number): Promise<number> {
  const { rows } = await db.query<{ total: string }>(
    `SELECT COALESCE(SUM(balance), 0) AS total FROM (${PAYABLES_SQL}) b WHERE balance > 0`,
    [businessId]
  );
  return parseFloat(rows[0].total);
}

/** Suppliers the business currently owes, biggest first. */
export async function listCreditors(businessId: number): Promise<{ name: string; balance: number }[]> {
  const { rows } = await db.query<{ name: string; balance: string }>(
    `SELECT name, balance FROM (${PAYABLES_SQL}) b WHERE balance > 0 ORDER BY balance DESC, name`,
    [businessId]
  );
  return rows.map((r) => ({ name: r.name, balance: parseFloat(r.balance) }));
}

/**
 * First in, first out: repayments clear the oldest debts first. Given someone's
 * credit purchases and what they've paid back in total, returns when the oldest
 * purchase that isn't fully covered was made, or null if everything is paid.
 */
export function oldestUnpaid(debts: { at: Date; amount: number }[], paid: number): Date | null {
  let covered = paid;
  for (const d of [...debts].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    if (covered + 0.005 < d.amount) return d.at;
    covered -= d.amount;
  }
  return null;
}

/** Whole days from `at` to `now`. */
export const daysSince = (at: Date, now = new Date()) => Math.max(0, Math.floor((now.getTime() - at.getTime()) / 86_400_000));

export interface AgedBalance {
  id: number;
  name: string;
  balance: number;
  oldestUnpaidDays: number;
}

/** Each balance with how long its oldest unpaid part has been waiting, longest first. */
async function aged(
  balancesSql: string,
  debtsSql: string,
  paidSql: string,
  businessId: number,
  now: Date
): Promise<AgedBalance[]> {
  const [owing, debts, paid] = await Promise.all([
    db.query<{ id: string; name: string; balance: string }>(`SELECT id, name, balance FROM (${balancesSql}) b WHERE balance > 0`, [businessId]),
    db.query<{ who: string; at: Date; amount: string }>(debtsSql, [businessId]),
    db.query<{ who: string; total: string }>(paidSql, [businessId]),
  ]);
  const paidBy = new Map(paid.rows.map((r) => [r.who, parseFloat(r.total)]));
  return owing.rows
    .map((r) => {
      const mine = debts.rows.filter((d) => d.who === r.id).map((d) => ({ at: d.at, amount: parseFloat(d.amount) }));
      const oldest = oldestUnpaid(mine, paidBy.get(r.id) ?? 0);
      return { id: Number(r.id), name: r.name, balance: parseFloat(r.balance), oldestUnpaidDays: oldest ? daysSince(oldest, now) : 0 };
    })
    .sort((a, b) => b.oldestUnpaidDays - a.oldestUnpaidDays || b.balance - a.balance);
}

/** Customers who owe, with the age of their oldest unpaid credit sale. */
export const listDebtorsWithAge = (businessId: number, now = new Date()) =>
  aged(
    BALANCES_SQL,
    `SELECT customer_id AS who, created_at AS at, amount FROM sales
     WHERE business_id = $1 AND voided_at IS NULL AND customer_id IS NOT NULL AND lower(trim(payment_method)) = 'credit'`,
    `SELECT customer_id AS who, SUM(amount) AS total FROM credit_payments WHERE business_id = $1 AND voided_at IS NULL GROUP BY 1`,
    businessId,
    now
  );

/** Suppliers the business owes, with the age of the oldest unpaid bill. */
export const listCreditorsWithAge = (businessId: number, now = new Date()) =>
  aged(
    PAYABLES_SQL,
    `SELECT supplier_id AS who, created_at AS at, amount FROM expenses WHERE business_id = $1 AND voided_at IS NULL AND on_credit AND supplier_id IS NOT NULL`,
    `SELECT supplier_id AS who, SUM(amount) AS total FROM supplier_payments WHERE business_id = $1 AND voided_at IS NULL GROUP BY 1`,
    businessId,
    now
  );

/** "today", "1 day", "18 days" */
export const ageText = (days: number) => (days === 0 ? 'today' : days === 1 ? '1 day' : `${days} days`);
