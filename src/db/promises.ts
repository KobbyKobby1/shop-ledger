import { db } from './pool';

/** Saves (or replaces) when a customer promised to pay. */
export async function setPromise(businessId: number, customerId: number, isoDay: string): Promise<void> {
  await db.query(
    `INSERT INTO payment_promises (business_id, customer_id, promised_for) VALUES ($1, $2, $3::date)
     ON CONFLICT (customer_id) DO UPDATE SET promised_for = EXCLUDED.promised_for, created_at = now(), nudged_for = NULL`,
    [businessId, customerId, isoDay]
  );
}

/** A customer's current promise date ("2026-10-24"), or null. */
export async function getPromise(customerId: number): Promise<string | null> {
  const { rows } = await db.query<{ day: string }>(
    `SELECT to_char(promised_for, 'YYYY-MM-DD') AS day FROM payment_promises WHERE customer_id = $1`,
    [customerId]
  );
  return rows[0]?.day ?? null;
}

/** Paid up: the promise is kept, forget it. */
export async function clearPromise(customerId: number): Promise<void> {
  await db.query('DELETE FROM payment_promises WHERE customer_id = $1', [customerId]);
}
