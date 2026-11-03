import { db } from '../db/pool';
import { ageText, listCreditorsWithAge, listDebtorsWithAge } from '../db/credit';
import { addDays, dayFromIso, formatShortDay, isBefore, isoDay, today, Day } from '../commands/dates';
import { formatGHS } from '../commands/parser';

// Thresholds for "needs attention".
export const OVERDUE_CREDIT_DAYS = 14;
export const OLD_BILL_DAYS = 30;
export const STALE_DELIVERY_HOURS = 24;
export const CASH_LOOKBACK_DAYS = 7;

/** Everything the rules look at, gathered from the database. */
export interface ExceptionData {
  debtors: { id: number; name: string; balance: number; oldestUnpaidDays: number }[];
  promises: { customerId: number; day: string }[]; // ISO days
  staleDeliveries: string[]; // ids
  closes: { day: string; counted: number; expected: number }[];
  creditors: { name: string; balance: number; oldestUnpaidDays: number }[];
}

/**
 * The lines to show, most urgent first: broken promises, overdue credit, cash
 * counts that were off, deliveries stuck, then old supplier bills.
 */
export function exceptionLines(d: ExceptionData, on: Day): string[] {
  const lines: string[] = [];
  const broke = new Set<number>();
  for (const p of d.promises) {
    const debtor = d.debtors.find((x) => x.id === p.customerId);
    if (!debtor || !isBefore(dayFromIso(p.day), on)) continue;
    broke.add(debtor.id);
    lines.push(`${debtor.name} promised to pay by ${formatShortDay(dayFromIso(p.day))}, still owes ${formatGHS(debtor.balance)}`);
  }
  for (const x of d.debtors) {
    if (broke.has(x.id) || x.oldestUnpaidDays <= OVERDUE_CREDIT_DAYS) continue;
    lines.push(`${x.name} owes ${formatGHS(x.balance)} · ${ageText(x.oldestUnpaidDays)}`);
  }
  for (const c of d.closes) {
    const diff = Math.round((c.counted - c.expected) * 100) / 100;
    if (diff === 0) continue;
    lines.push(`Cash was ${diff < 0 ? 'short' : 'over'} ${formatGHS(Math.abs(diff))} on ${formatShortDay(dayFromIso(c.day))}`);
  }
  if (d.staleDeliveries.length) {
    const n = d.staleDeliveries.length;
    lines.push(`${n} ${n === 1 ? 'delivery' : 'deliveries'} pending over a day (${d.staleDeliveries.map((id) => `#${id}`).join(', ')})`);
  }
  for (const x of d.creditors) {
    if (x.oldestUnpaidDays <= OLD_BILL_DAYS) continue;
    lines.push(`${x.name}: you owe ${formatGHS(x.balance)} · ${ageText(x.oldestUnpaidDays)}`);
  }
  return lines;
}

export async function getExceptions(businessId: number, now = new Date()): Promise<string[]> {
  const on = today(now);
  const [debtors, creditors, promises, deliveries, closes] = await Promise.all([
    listDebtorsWithAge(businessId, now),
    listCreditorsWithAge(businessId, now),
    db.query<{ customer_id: string; day: string }>(
      `SELECT customer_id, to_char(promised_for, 'YYYY-MM-DD') AS day FROM payment_promises WHERE business_id = $1`,
      [businessId]
    ),
    db.query<{ id: string }>(
      `SELECT id FROM deliveries WHERE business_id = $1 AND status = 'pending' AND voided_at IS NULL
       AND created_at < now() - make_interval(hours => $2) ORDER BY id`,
      [businessId, STALE_DELIVERY_HOURS]
    ),
    db.query<{ day: string; counted: string; expected: string }>(
      `SELECT to_char(day, 'YYYY-MM-DD') AS day, counted, expected FROM daily_closes
       WHERE business_id = $1 AND day >= $2::date ORDER BY day`,
      [businessId, isoDay(addDays(on, -CASH_LOOKBACK_DAYS))]
    ),
  ]);
  return exceptionLines(
    {
      debtors,
      creditors,
      promises: promises.rows.map((r) => ({ customerId: Number(r.customer_id), day: r.day })),
      staleDeliveries: deliveries.rows.map((r) => r.id),
      closes: closes.rows.map((r) => ({ day: r.day, counted: parseFloat(r.counted), expected: parseFloat(r.expected) })),
    },
    on
  );
}

/** The "NEEDS ATTENTION" block at the top of a report: at most `max` lines. */
export function attentionBlock(lines: string[], max = 5): string {
  if (!lines.length) return '✅ All clear: nothing needs your attention.';
  const shown = lines.slice(0, max).map((l) => `⚠️ ${l}`);
  const more = lines.length > max ? [`…and ${lines.length - max} more. Send EXCEPTIONS to see them all.`] : [];
  return ['*Needs your attention*', ...shown, ...more].join('\n');
}
