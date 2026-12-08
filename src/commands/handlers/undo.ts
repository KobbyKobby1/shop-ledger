import { db, withTransaction } from '../../db/pool';
import { formatGHS } from '../parser';
import { TIMEZONE } from '../dates';
import { CommandHandler, Reply } from '../types';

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

// The column owners know a record by. Sales are numbered per shop (sale #1, #2...);
// other records still use their row id.
const ID_COL: Record<Kind, string> = { sale: 'number', expense: 'id', bill: 'id', stock: 'id', delivery: 'id', payment: 'id', payout: 'id' };

// Expenses and bills share a table; this keeps "expense #5" from matching a bill.
const KIND_FILTER: Partial<Record<Kind, string>> = { expense: 'AND NOT on_credit', bill: 'AND on_credit' };

// The picker's groups, in the order sellers reach for them.
const GROUPS: { kind: Kind; title: string; plural: string }[] = [
  { kind: 'sale', title: 'Sales', plural: 'sales' },
  { kind: 'expense', title: 'Expenses', plural: 'expenses' },
  { kind: 'payment', title: 'Payments received', plural: 'payments' },
  { kind: 'stock', title: 'Stock changes', plural: 'stock' },
  { kind: 'bill', title: 'Supplier bills', plural: 'bills' },
  { kind: 'payout', title: 'Paid to suppliers', plural: 'payouts' },
  { kind: 'delivery', title: 'Deliveries', plural: 'deliveries' },
];
const LABEL: Record<Kind, string> = {
  sale: 'Sale', expense: 'Expense', payment: 'Payment', stock: 'Stock change', bill: 'Bill', payout: 'Payment to supplier', delivery: 'Delivery',
};
const PAGE = 10; // a WhatsApp list holds 10 rows

/**
 * UNDO                -> "What would you like to fix?" (a list of record types)
 * UNDO SALES          -> your last 10 sales; tap one to see it
 * UNDO SHOW sale 46   -> that sale, with [Remove it] [Change it] [Keep it]
 * UNDO LAST           -> your most recent record, same choice
 * UNDO <kind> <id>    -> removes that exact record (the Undo and Remove buttons,
 *                        so tapping an old message can't hit a newer record)
 * "Removed" = marked void (voided_at), never deleted, so there's a trace; every
 * read ignores void records. Reverses the record's effect on stock, in one
 * transaction so a record is never voided without its stock being restored.
 */
export const handleUndo: CommandHandler = async (business, rest) => {
  const words = rest.trim().toLowerCase().replace('#', ' ').split(/\s+/).filter(Boolean);

  if (!words.length) {
    return {
      text: 'What would you like to fix? Pick a type and I’ll show you the latest ones.',
      options: [{ id: 'UNDO LAST', title: 'My last record' }, ...GROUPS.map((g) => ({ id: `UNDO ${g.plural.toUpperCase()}`, title: g.title }))],
    };
  }
  if (words[0] === 'keep') return 'No problem, I’ve left it as it is.';
  if (words[0] === 'last') {
    const latest = await findLatest(business.id);
    return latest ? showRecord(business.id, latest) : 'There’s nothing to fix yet: you haven’t recorded anything.';
  }
  if (words[0] === 'show') return showRecord(business.id, { kind: words[1] as Kind, id: words[2] ?? '' });

  const group = GROUPS.find((g) => g.plural === words[0] || g.kind === words[0]);
  if (group && words.length === 1) return listRecords(business.id, group.kind);

  const [kind, id] = words;
  if (!KINDS.includes(kind as Kind) || !/^\d+$/.test(id ?? '')) {
    return { text: 'I didn’t quite get that. Tap below to pick what to fix.', options: [{ id: 'UNDO', title: 'Fix a mistake' }] };
  }
  const done = await undoById(business.id, { kind: kind as Kind, id });
  return done ? `✅ ${done}` : 'I couldn’t find that one. It may already be removed.';
};

interface RecordSummary {
  id: string;
  title: string; // "GHS 60.00 · 2 × jollof"
  detail: string; // "Kwame · credit"
  at: Date;
}

// One query per kind; fixed SQL text, only ids and the business are parameters.
const SUMMARY_SQL: Record<Kind, string> = {
  sale: `SELECT s.number::text AS id, s.amount, COALESCE(s.quantity, 1) AS qty, s.product_name_raw AS what, c.name AS who,
           CASE WHEN s.payment_method ILIKE 'credit' THEN 'on credit' ELSE s.payment_method END AS how, s.created_at AS at
         FROM sales s LEFT JOIN customers c ON c.id = s.customer_id WHERE s.business_id = $1 AND s.voided_at IS NULL`,
  expense: `SELECT e.id, e.amount, NULL AS qty, e.description AS what, NULL AS who, NULL AS how, e.created_at AS at
         FROM expenses e WHERE e.business_id = $1 AND e.voided_at IS NULL AND NOT e.on_credit`,
  bill: `SELECT e.id, e.amount, NULL AS qty, e.description AS what, s.name AS who, NULL AS how, e.created_at AS at
         FROM expenses e LEFT JOIN suppliers s ON s.id = e.supplier_id WHERE e.business_id = $1 AND e.voided_at IS NULL AND e.on_credit`,
  payment: `SELECT p.id, p.amount, NULL AS qty, NULL AS what, c.name AS who, NULL AS how, p.created_at AS at
         FROM credit_payments p JOIN customers c ON c.id = p.customer_id WHERE p.business_id = $1 AND p.voided_at IS NULL`,
  payout: `SELECT p.id, p.amount, NULL AS qty, NULL AS what, s.name AS who, NULL AS how, p.created_at AS at
         FROM supplier_payments p JOIN suppliers s ON s.id = p.supplier_id WHERE p.business_id = $1 AND p.voided_at IS NULL`,
  stock: `SELECT m.id, NULL AS amount, m.change_quantity AS qty, m.product_name_raw AS what, NULL AS who, m.movement_type AS how, m.created_at AS at
         FROM stock_movements m WHERE m.business_id = $1 AND m.voided_at IS NULL`,
  delivery: `SELECT d.id, d.amount, NULL AS qty, d.location AS what, d.customer_name AS who, d.status AS how, d.created_at AS at
         FROM deliveries d WHERE d.business_id = $1 AND d.voided_at IS NULL`,
};

// Each kind's main table alias in SUMMARY_SQL.
const ALIAS: Record<Kind, string> = { sale: 's', expense: 'e', bill: 'e', payment: 'p', payout: 'p', stock: 'm', delivery: 'd' };

type SummaryRow = { id: string; amount: string | null; qty: string | null; what: string | null; who: string | null; how: string | null; at: Date };

function summarise(kind: Kind, r: SummaryRow): RecordSummary {
  const money = r.amount !== null ? formatGHS(parseFloat(r.amount)) : null;
  const qty = r.qty !== null ? parseFloat(r.qty) : 1;
  // title: what it was (fits a list row); detail: the amount and who.
  const [title, ...detail] =
    kind === 'sale' ? [`${qty !== 1 ? `${qty} × ` : ''}${r.what}`, money, r.who, r.how]
    : kind === 'payment' ? [`From ${r.who}`, money]
    : kind === 'payout' ? [`To ${r.who}`, money]
    : kind === 'stock' ? [`${qty > 0 ? '+' : ''}${qty} ${r.what}`, r.how]
    : kind === 'delivery' ? [`${r.who}`, money, r.what, r.how]
    : [`${r.what}`, money, r.who];
  return { id: r.id, title: title!, detail: detail.filter(Boolean).join(' · '), at: r.at };
}

const WHEN = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
const when = (d: Date) => WHEN.format(d).replace(',', '');

/** The latest PAGE records of one kind as a tappable list. */
async function listRecords(businessId: number, kind: Kind): Promise<Reply | string> {
  const { rows } = await db.query<SummaryRow>(`${SUMMARY_SQL[kind]} ORDER BY at DESC, id DESC LIMIT ${PAGE}`, [businessId]);
  const group = GROUPS.find((g) => g.kind === kind)!;
  if (!rows.length) return `You don’t have any ${group.title.toLowerCase()} to fix.`;
  return {
    text: `Your latest ${group.title.toLowerCase()}, newest first. Tap the one you want to fix.${rows.length === PAGE ? `\n\nOlder one? Send its number, e.g. UNDO SHOW ${kind} ${rows[rows.length - 1].id}` : ''}`,
    options: rows.map((r) => {
      const s = summarise(kind, r);
      return { id: `UNDO SHOW ${kind} ${r.id}`, title: `#${r.id} ${s.title}`.slice(0, 24), description: [s.detail, when(s.at)].filter(Boolean).join(' · ').slice(0, 72) };
    }),
  };
}

/** One record with what can be done to it. */
async function showRecord(businessId: number, ref: RecordRef): Promise<Reply | string> {
  if (!KINDS.includes(ref.kind) || !/^\d+$/.test(ref.id)) return 'I couldn’t find that one.';
  const { rows } = await db.query<SummaryRow>(`${SUMMARY_SQL[ref.kind]} AND ${ALIAS[ref.kind]}.${ID_COL[ref.kind]} = $2`, [businessId, ref.id]);
  if (!rows[0]) return 'I couldn’t find that one. It may already be removed.';
  const s = summarise(ref.kind, rows[0]);
  return {
    text: `${[`*${LABEL[ref.kind]} #${ref.id}*`, s.title, s.detail, when(s.at)].filter(Boolean).join('\n')}\n\nWhat would you like to do?`,
    options: [
      { id: `UNDO ${ref.kind} ${ref.id}`, title: 'Remove it' },
      { id: `EDIT ${ref.kind} #${ref.id}`, title: 'Change it' },
      { id: 'UNDO KEEP', title: 'Keep it' },
    ],
  };
}

/** What the owner typed to create a record, for "change it" (null if it wasn't typed, e.g. a paid link). */
export async function typedText(businessId: number, { kind, id }: RecordRef): Promise<string | null> {
  const { rows } = await db.query<{ raw_message: string }>(
    `SELECT raw_message FROM ${TABLES[kind]} WHERE ${ID_COL[kind]} = $1 AND business_id = $2 AND voided_at IS NULL ${KIND_FILTER[kind] ?? ''}`,
    [id, businessId]
  );
  return rows[0]?.raw_message ?? null;
}

/** The business's most recent record, optionally of one kind. */
export async function findLatest(businessId: number, kind?: Kind): Promise<RecordRef | null> {
  const { rows } = await db.query<RecordRef>(
    `SELECT kind, id FROM (
       SELECT 'sale' AS kind, number::text AS id, created_at FROM sales WHERE business_id = $1 AND voided_at IS NULL
       UNION ALL SELECT CASE WHEN on_credit THEN 'bill' ELSE 'expense' END, id::text, created_at FROM expenses WHERE business_id = $1 AND voided_at IS NULL
       UNION ALL SELECT 'stock', id::text, created_at FROM stock_movements WHERE business_id = $1 AND voided_at IS NULL
       UNION ALL SELECT 'delivery', id::text, created_at FROM deliveries WHERE business_id = $1 AND voided_at IS NULL
       UNION ALL SELECT 'payment', id::text, created_at FROM credit_payments WHERE business_id = $1 AND voided_at IS NULL
       UNION ALL SELECT 'payout', id::text, created_at FROM supplier_payments WHERE business_id = $1 AND voided_at IS NULL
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
    `SELECT 1 FROM ${TABLES[kind]} WHERE ${ID_COL[kind]} = $1 AND business_id = $2 AND voided_at IS NULL ${KIND_FILTER[kind] ?? ''}`,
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
      `UPDATE sales SET voided_at = now(), voided_reason = $3 WHERE number = $1 AND business_id = $2 AND voided_at IS NULL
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
    return `Removed the sale of ${formatGHS(parseFloat(sale.amount))} (${sale.product_name_raw})`;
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
      ? `Removed the bill of ${amount} from ${rows[0].supplier} (${rows[0].description})`
      : `Removed the expense of ${amount} (${rows[0].description})`;
  }

  if (kind === 'payout') {
    const { rows } = await db.query<{ amount: string; name: string }>(
      `UPDATE supplier_payments p SET voided_at = now(), voided_reason = $3 FROM suppliers s
       WHERE p.id = $1 AND p.business_id = $2 AND p.voided_at IS NULL AND s.id = p.supplier_id
       RETURNING p.amount, s.name`,
      [id, businessId, reason]
    );
    if (!rows[0]) return null;
    return `Removed the payment of ${formatGHS(parseFloat(rows[0].amount))} to ${rows[0].name}`;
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
    return `Removed the stock change (${change > 0 ? '+' : ''}${change} ${movement.product_name_raw})`;
  }

  if (kind === 'payment') {
    const { rows } = await db.query<{ amount: string; name: string }>(
      `UPDATE credit_payments p SET voided_at = now(), voided_reason = $3 FROM customers c
       WHERE p.id = $1 AND p.business_id = $2 AND p.voided_at IS NULL AND c.id = p.customer_id
       RETURNING p.amount, c.name`,
      [id, businessId, reason]
    );
    if (!rows[0]) return null;
    return `Removed the payment of ${formatGHS(parseFloat(rows[0].amount))} from ${rows[0].name}`;
  }

  const { rows } = await db.query<{ customer_name: string }>(
    'UPDATE deliveries SET voided_at = now(), voided_reason = $3 WHERE id = $1 AND business_id = $2 AND voided_at IS NULL RETURNING customer_name',
    [id, businessId, reason]
  );
  if (!rows[0]) return null;
  return `Removed the delivery #${id} (${rows[0].customer_name})`;
}
