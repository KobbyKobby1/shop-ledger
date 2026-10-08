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
              WHERE s.customer_id = c.id AND lower(trim(s.payment_method)) = 'credit'), 0)
    - COALESCE((SELECT SUM(p.amount) FROM credit_payments p WHERE p.customer_id = c.id), 0)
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
    COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.supplier_id = s.id AND e.on_credit), 0)
    - COALESCE((SELECT SUM(p.amount) FROM supplier_payments p WHERE p.supplier_id = s.id), 0)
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
