import { db } from './pool';

// New-stock alerts: who asked a shop for its news, and what the shop sent.
// See stock_alert_subscribers in schema.sql for how consent works.

export interface Subscriber {
  phone: string;
  name: string | null;
}

/** One alert a day per shop, so customers who asked aren't flooded. */
export const ALERT_COOLDOWN_HOURS = 24;
/** Longest alert text: it goes into a template line, and short reads better. */
export const ALERT_MAX_LENGTH = 200;

/**
 * A customer ticked "send me new stock" and their payment went through. A
 * fresh tick also undoes an earlier opt-out: it's new consent.
 */
export async function subscribe(businessId: number, phone: string, name: string | null): Promise<void> {
  await db.query(
    `INSERT INTO stock_alert_subscribers (business_id, phone, name) VALUES ($1, $2, $3)
     ON CONFLICT (business_id, phone) DO UPDATE
       SET name = COALESCE(EXCLUDED.name, stock_alert_subscribers.name), opted_in_at = now(), opted_out_at = NULL`,
    [businessId, phone, name]
  );
}

/**
 * Stops alerts to this phone: from one shop, or from every shop when no
 * shop is given (a plain STOP). Returns the names of the shops it stopped.
 */
export async function unsubscribe(phone: string, businessId?: number): Promise<string[]> {
  const { rows } = await db.query<{ name: string }>(
    `UPDATE stock_alert_subscribers s SET opted_out_at = now()
     FROM businesses b
     WHERE b.id = s.business_id AND s.phone = $1 AND s.opted_out_at IS NULL AND ($2::bigint IS NULL OR s.business_id = $2)
     RETURNING b.name`,
    [phone, businessId ?? null]
  );
  return rows.map((r) => r.name);
}

/** Everyone currently asking this shop for its news. */
export async function activeSubscribers(businessId: number): Promise<Subscriber[]> {
  const { rows } = await db.query<Subscriber>(
    'SELECT phone, name FROM stock_alert_subscribers WHERE business_id = $1 AND opted_out_at IS NULL ORDER BY opted_in_at',
    [businessId]
  );
  return rows;
}

/** The shops this phone gets alerts from, with each owner's number (to message the shop directly). */
export async function shopsFollowedBy(phone: string): Promise<{ id: number; name: string; owner: string }[]> {
  const { rows } = await db.query<{ id: number; name: string; owner: string }>(
    `SELECT b.id, b.name, b.owner_whatsapp_number AS owner FROM stock_alert_subscribers s
     JOIN businesses b ON b.id = s.business_id
     WHERE s.phone = $1 AND s.opted_out_at IS NULL ORDER BY s.opted_in_at DESC`,
    [phone]
  );
  return rows;
}

/** When this shop can send its next alert, or null if it can send now. */
export async function nextAlertAllowedAt(businessId: number): Promise<Date | null> {
  const { rows } = await db.query<{ next: Date }>(
    `SELECT created_at + make_interval(hours => $2) AS next FROM stock_alerts
     WHERE business_id = $1 AND created_at > now() - make_interval(hours => $2)
     ORDER BY created_at DESC LIMIT 1`,
    [businessId, ALERT_COOLDOWN_HOURS]
  );
  return rows[0]?.next ?? null;
}

/** Saves an alert before it goes out (so a second tap can't send it twice); returns its id. */
export async function startAlert(businessId: number, message: string, recipients: number): Promise<number> {
  const { rows } = await db.query<{ id: number }>(
    'INSERT INTO stock_alerts (business_id, message, recipients) VALUES ($1, $2, $3) RETURNING id',
    [businessId, message, recipients]
  );
  return rows[0].id;
}

export async function finishAlert(id: number, sent: number): Promise<void> {
  await db.query('UPDATE stock_alerts SET sent = $2 WHERE id = $1', [id, sent]);
}

/**
 * What the seller typed, made fit for an alert: one line, no doubled spaces,
 * no leading "new"/":" (NEW: black sneakers), at most ALERT_MAX_LENGTH.
 */
export function cleanAlertText(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[:\-–—,.\s]+/, '')
    .slice(0, ALERT_MAX_LENGTH)
    .trim();
}
