import { db, withTransaction } from '../../db/pool';
import { formatGHS } from '../parser';
import { CommandHandler } from '../types';

// bill = a purchase on credit from a supplier (an expense with on_credit);
// payout = a payment made to a supplier.
export const KINDS = ['sale', 'expense', 'bill', 'stock', 'delivery', 'payment', 'payout'] as const;
export type Kind = (typeof KINDS)[number];
export interface RecordRef {
  kind: Kind;
  id: string;
}

const TABLES: Record<Kind, string> = {
  sale: 'sales',
  expense: 'expenses',
  stock: 'stock_movements',
  delivery: 'deliveries',
  payment: 'credit_payments',
  bill: 'expenses',
  payout: 'supplier_payments',
};

// Expenses and bills share a table; this keeps "expense #5" from matching a bill.
const KIND_FILTER: Partial<Record<Kind, string>> = { expense: 'AND NOT on_credit', bill: 'AND on_credit' };

/**
 * UNDO              -> removes the most recent sale, expense, bill, stock change,
 *                      delivery, or payment (from a customer or to a supplier)
 * UNDO <kind> <id>  -> removes that exact record (what the Undo button sends,
 *                      so tapping it on an old message can't hit a newer record)
 * "Removed" = marked void (voided_at), never deleted, so there's a trace; every
 * read ignores void records. Reverses the record's effect on stock, in one
 * transaction so a record is never voided without its stock being restored.
 */
export const handleUndo: CommandHandler = async (business, rest) => {
  let target: RecordRef | null = null;
  if (rest.trim()) {
    const [kind, id] = rest.trim().toLowerCase().replace('#', ' ').split(/\s+/);
    if (!KINDS.includes(kind as Kind) || !/^\d+$/.test(id ?? '')) {
      return `Couldn't read that. Send UNDO to remove your last record, or e.g. UNDO SALE 12.`;
    }
    target = { kind: kind as Kind, id };
  }

  const record = target ?? (await findLatest(business.id));
  if (!record) return 'Nothing to undo — you have no records yet.';
  return (
    (await undoById(business.id, record)) ??
    (target
      ? "Couldn't find that record — it may already be undone."
      : 'That record was already undone. Send UNDO again to remove the one before it.')
  );
};

/** The business's most recent record, optionally of one kind. */
export async function findLatest(businessId: number, kind?: Kind): Promise<RecordRef | null> {
  const { rows } = await db.query<RecordRef>(
    `SELECT kind, id FROM (
       SELECT 'sale' AS kind, id, created_at FROM sales WHERE business_id = $1 AND voided_at IS NULL
       UNION ALL SELECT CASE WHEN on_credit THEN 'bill' ELSE 'expense' END, id, created_at FROM expenses WHERE business_id = $1 AND voided_at IS NULL
       UNION ALL SELECT 'stock', id, created_at FROM stock_movements WHERE business_id = $1 AND voided_at IS NULL
       UNION ALL SELECT 'delivery', id, created_at FROM deliveries WHERE business_id = $1 AND voided_at IS NULL
       UNION ALL SELECT 'payment', id, created_at FROM credit_payments WHERE business_id = $1 AND voided_at IS NULL
       UNION ALL SELECT 'payout', id, created_at FROM supplier_payments WHERE business_id = $1 AND voided_at IS NULL
     ) records
     WHERE $2::text IS NULL OR kind = $2
     ORDER BY created_at DESC
     LIMIT 1`,
    [businessId, kind ?? null]
  );
  return rows[0] ?? null;
}

export async function recordExists(businessId: number, { kind, id }: RecordRef): Promise<boolean> {
  // TABLES and KIND_FILTER are fixed maps, so no user input reaches the SQL text.
  const { rows } = await db.query(
    `SELECT 1 FROM ${TABLES[kind]} WHERE id = $1 AND business_id = $2 AND voided_at IS NULL ${KIND_FILTER[kind] ?? ''}`,
    [id, businessId]
  );
  return rows.length > 0;
}

/**
 * Voids one record and reverses its stock effect, atomically. Inside EDIT
 * this joins EDIT's transaction, so replacing the old record and saving the
 * new one happen together or not at all. Returns what was undone, or null.
 */
export function undoById(businessId: number, { kind, id }: RecordRef, reason: 'undo' | 'edit' = 'undo'): Promise<string | null> {
  return withTransaction(() => undoRecord(businessId, kind, id, reason));
}

/**
 * Voids one record and reverses its stock effect. Returns null if no such
 * live record exists for this business (already undone, or someone else's id —
 * every update is scoped by business_id).
 */
async function undoRecord(businessId: number, kind: Kind, id: string, reason: string): Promise<string | null> {
  if (kind === 'sale') {
    // Sales recorded before quantities existed have NULL quantity and took 1 off stock.
    const { rows } = await db.query<{ product_id: string | null; product_name_raw: string; amount: string; quantity: string }>(
      `UPDATE sales SET voided_at = now(), voided_reason = $3 WHERE id = $1 AND business_id = $2 AND voided_at IS NULL
       RETURNING product_id, product_name_raw, amount, COALESCE(quantity, 1) AS quantity`,
      [id, businessId, reason]
    );
    const sale = rows[0];
    if (!sale) return null;
    if (sale.product_id) {
      await db.query(
        'UPDATE products SET stock_quantity = stock_quantity + $2, updated_at = now() WHERE id = $1',
        [sale.product_id, sale.quantity]
      );
    }
    return `Undone: sale of ${formatGHS(parseFloat(sale.amount))} (${sale.product_name_raw})`;
  }

  if (kind === 'expense' || kind === 'bill') {
    const { rows } = await db.query<{ description: string; amount: string; supplier: string | null }>(
      `UPDATE expenses e SET voided_at = now(), voided_reason = $3
       WHERE e.id = $1 AND e.business_id = $2 AND e.voided_at IS NULL ${KIND_FILTER[kind]}
       RETURNING e.description, e.amount, (SELECT name FROM suppliers WHERE id = e.supplier_id) AS supplier`,
      [id, businessId, reason]
    );
    if (!rows[0]) return null;
    const amount = formatGHS(parseFloat(rows[0].amount));
    return kind === 'bill'
      ? `Undone: bill of ${amount} from ${rows[0].supplier} (${rows[0].description})`
      : `Undone: expense of ${amount} (${rows[0].description})`;
  }

  if (kind === 'payout') {
    const { rows } = await db.query<{ amount: string; name: string }>(
      `UPDATE supplier_payments p SET voided_at = now(), voided_reason = $3 FROM suppliers s
       WHERE p.id = $1 AND p.business_id = $2 AND p.voided_at IS NULL AND s.id = p.supplier_id
       RETURNING p.amount, s.name`,
      [id, businessId, reason]
    );
    if (!rows[0]) return null;
    return `Undone: payment of ${formatGHS(parseFloat(rows[0].amount))} to ${rows[0].name}`;
  }

  if (kind === 'stock') {
    const { rows } = await db.query<{ product_id: string | null; product_name_raw: string; change_quantity: string }>(
      `UPDATE stock_movements SET voided_at = now(), voided_reason = $3 WHERE id = $1 AND business_id = $2 AND voided_at IS NULL
       RETURNING product_id, product_name_raw, change_quantity`,
      [id, businessId, reason]
    );
    const movement = rows[0];
    if (!movement) return null;
    const change = parseFloat(movement.change_quantity);
    if (movement.product_id) {
      await db.query(
        'UPDATE products SET stock_quantity = stock_quantity - $2, updated_at = now() WHERE id = $1',
        [movement.product_id, change]
      );
    }
    return `Undone: stock ${change > 0 ? 'added' : 'removed'} (${Math.abs(change)} ${movement.product_name_raw})`;
  }

  if (kind === 'payment') {
    const { rows } = await db.query<{ amount: string; name: string }>(
      `UPDATE credit_payments p SET voided_at = now(), voided_reason = $3 FROM customers c
       WHERE p.id = $1 AND p.business_id = $2 AND p.voided_at IS NULL AND c.id = p.customer_id
       RETURNING p.amount, c.name`,
      [id, businessId, reason]
    );
    if (!rows[0]) return null;
    return `Undone: payment of ${formatGHS(parseFloat(rows[0].amount))} from ${rows[0].name}`;
  }

  const { rows } = await db.query<{ customer_name: string }>(
    'UPDATE deliveries SET voided_at = now(), voided_reason = $3 WHERE id = $1 AND business_id = $2 AND voided_at IS NULL RETURNING customer_name',
    [id, businessId, reason]
  );
  if (!rows[0]) return null;
  return `Undone: delivery #${id} (${rows[0].customer_name})`;
}
