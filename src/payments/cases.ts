import crypto from 'crypto';
import { db, withTransaction } from '../db/pool';
import { formatGHS, internationalPhone } from '../commands/parser';
import { sendWhatsAppMessage } from '../whatsapp/client';
import { channelName, refundTransaction, VerifiedTransaction } from './paystack';
import { publicUrl } from './pages';
import { itemText, linkCodeFromReference, linkItems, recordLinkSale, LinkRow } from './links';

// Refund cases. When one order is paid twice, the system already knows every
// fact (both Paystack-confirmed payments, who paid, how much, when), so a case
// opens by itself: nobody has to report it or prove it. The customer chooses:
// a refund (the seller returns their share by MoMo; we refund our service fee)
// or keeping it as a second order. Every step is logged in case_events.
// Sellers who don't act are reminded, then the case goes to staff.

export interface RefundCase {
  id: number;
  code: string;
  business_id: number;
  link_id: number | null;
  payment_reference: string;
  original_reference: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  customer_token: string | null; // only the customer gets it; see customerCanAct
  total: string;
  vendor_share: string;
  fee: string;
  channel: string | null;
  status: 'awaiting_vendor' | 'vendor_sent' | 'escalated' | 'resolved' | 'kept';
  fee_refunded_at: Date | null;
  reminders: number;
  vendor_sent_at: Date | null;
  resolved_at: Date | null;
  created_at: Date;
}

/** How long a seller has to return a double payment before staff step in. */
export const RETURN_DAYS = 3;

// No 0/O, 1/I/L: case codes are read out over the phone.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const newCaseCode = () => `R-${Array.from(crypto.randomBytes(6), (b) => ALPHABET[b % ALPHABET.length]).join('')}`;
export const isCaseCode = (s: string) => /^R-[A-HJ-NP-Z2-9]{6}$/.test(s.trim().toUpperCase());

/** Shop Ledger staff: the WhatsApp numbers in STAFF_WHATSAPP (comma-separated). */
export const staffPhones = () =>
  (process.env.STAFF_WHATSAPP ?? '')
    .split(/[,;]/) // numbers may contain spaces: "+233 20 999 0000, 0551112222"
    .map((n) => internationalPhone(n) ?? '')
    .filter(Boolean);
export const isStaff = (phone: string) => staffPhones().includes(phone);

/**
 * Tells staff about something that needs a person. Always written to the
 * server log too, which is what an error alert service will pick up.
 * ponytail: plain WhatsApp only reaches staff who messaged the bot in the last
 * 24 hours; add a template (like payment_received) if staff miss alerts.
 */
export async function notifyStaff(text: string): Promise<void> {
  console.error(`[STAFF] ${text.replace(/\n/g, ' | ')}`);
  for (const phone of staffPhones()) {
    await sendWhatsAppMessage(phone, text).catch((err) => console.error('Staff alert failed:', err));
  }
}

export async function logEvent(caseId: number, actor: 'system' | 'vendor' | 'customer' | 'staff', event: string): Promise<void> {
  await db.query('INSERT INTO case_events (case_id, actor, event) VALUES ($1, $2, $3)', [caseId, actor, event]);
}

export async function caseEvents(caseId: number) {
  const { rows } = await db.query<{ at: Date; actor: string; event: string }>(
    'SELECT at, actor, event FROM case_events WHERE case_id = $1 ORDER BY at, id',
    [caseId]
  );
  return rows;
}

/** "2 × jollof (large), kelewele" for a link. */
async function orderText(link: LinkRow): Promise<string> {
  if (link.kind === 'cart') return (await linkItems(link.id)).map(itemText).join(', ');
  if (link.kind === 'sale') return itemText({ productName: link.product_name ?? 'item', label: link.price_label, quantity: parseFloat(link.quantity ?? '1') });
  return 'payment towards what they owe';
}

export const helpUrl = () => `${publicUrl()}/help`;

/** What announceCase needs, gathered inside the payment's transaction. */
export interface CaseAnnouncement {
  c: RefundCase;
  shop: string;
  ownerPhone: string;
  order: string;
  firstSale: string | null;
}

/** Opens a case for a second payment of an order already paid. Runs inside completePayment's transaction. */
export async function openCase(link: LinkRow, tx: VerifiedTransaction): Promise<CaseAnnouncement> {
  const total = tx.amount / 100;
  const share = parseFloat(link.amount);
  const fee = Math.round((total - share) * 100) / 100;
  let code = newCaseCode();
  for (let tries = 0; (await db.query('SELECT 1 FROM refund_cases WHERE code = $1', [code])).rows.length && tries < 5; tries++) code = newCaseCode();
  const { rows } = await db.query<RefundCase>(
    `INSERT INTO refund_cases (code, business_id, link_id, payment_reference, original_reference, customer_name, customer_phone, total, vendor_share, fee, channel, customer_token)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *`,
    [code, link.business_id, link.id, tx.reference, link.paystack_reference, link.payer_name, internationalPhone(link.payer_phone) ?? link.payer_phone,
     total, share, fee, channelName(tx.channel), crypto.randomBytes(16).toString('base64url')]
  );
  const c = rows[0];
  await logEvent(c.id, 'system', `Second payment confirmed by Paystack: ${tx.reference}, ${formatGHS(total)} (${channelName(tx.channel)}). Order already paid by ${link.paystack_reference}.`);
  await logEvent(c.id, 'system', `Seller asked to return ${formatGHS(share)} by MoMo within ${RETURN_DAYS} days; ${formatGHS(fee)} service fee to be refunded by Shop Ledger.`);
  const { rows: b } = await db.query<{ name: string; phone: string }>('SELECT name, owner_whatsapp_number AS phone FROM businesses WHERE id = $1', [link.business_id]);
  return { c, shop: b[0].name, ownerPhone: b[0].phone, order: await orderText(link), firstSale: link.sale_id ? String(link.sale_id) : null };
}

/** The seller's alert for a new case. */
export function vendorCaseMessage(a: CaseAnnouncement): string {
  const c = a.c;
  return [
    `Duplicate payment: action required`,
    `Case ${c.code}`,
    `Order: ${a.order}`,
    `Customer: ${c.customer_name ?? 'Customer'}, +${c.customer_phone}`,
    `The customer paid ${formatGHS(parseFloat(c.total))} twice. The first payment is recorded${a.firstSale ? ` (Sale #${a.firstSale})` : ''}.`,
    `Please return ${formatGHS(parseFloat(c.vendor_share))} to the customer by MoMo within ${RETURN_DAYS} days, then tap "Refund sent".`,
    `If the customer wants to keep both orders, they can choose that at ${helpUrl()} with case ${c.code}.`,
    `Shop Ledger will refund the ${formatGHS(parseFloat(c.fee))} service fee.`,
  ].join('\n');
}

export async function announceCase(a: CaseAnnouncement): Promise<void> {
  await sendWhatsAppMessage(a.ownerPhone, {
    text: vendorCaseMessage(a),
    options: [
      { id: `CASE SENT ${a.c.code}`, title: 'Refund sent' },
      { id: `CASE ${a.c.code}`, title: 'View case' },
    ],
  }).catch((err) => console.error('Case notice to seller failed:', err));
  await notifyStaff(
    `New refund case ${a.c.code}: ${a.shop} (+${a.ownerPhone}), customer ${a.c.customer_name} +${a.c.customer_phone} paid ${formatGHS(parseFloat(a.c.total))} twice. ` +
      `Seller asked to return ${formatGHS(parseFloat(a.c.vendor_share))}. Send STAFF CASE ${a.c.code} for details.`
  );
}

export async function caseByCode(code: string): Promise<CaseWithShop | null> {
  const { rows } = await db.query(
    `SELECT c.*, b.name AS shop, b.owner_whatsapp_number AS owner_phone FROM refund_cases c JOIN businesses b ON b.id = c.business_id WHERE c.code = $1`,
    [code.trim().toUpperCase()]
  );
  return rows[0] ?? null;
}

/**
 * What a customer typed on /help: a case number, a receipt number (the
 * payment link's code) or a payment reference, plus the phone they paid
 * with. The phone must match, so a number alone reveals nothing. Returns the
 * case, or for an order with no case, the order's payment details.
 */
export type CaseWithShop = RefundCase & { shop: string; owner_phone: string };
export interface OrderForHelp {
  id: number; code: string; shop: string; payer_phone: string | null; status: string; amount: string; fee: string; paid_at: Date | null; paystack_reference: string | null;
}
export async function lookupForCustomer(
  query: string,
  phoneTyped: string
): Promise<{ error: string } | { case: CaseWithShop } | { order: OrderForHelp }> {
  const phone = internationalPhone(phoneTyped);
  const q = query.trim();
  if (!phone || !q) return { error: 'Enter your case or receipt number and the phone number you paid with.' };
  if (isCaseCode(q)) {
    const c = await caseByCode(q);
    if (!c || c.customer_phone !== phone) return { error: 'We couldn’t find that case for that phone number.' };
    return { case: c };
  }
  const code = linkCodeFromReference(q) ?? (/^[A-Za-z0-9]{10}$/.test(q) ? q : null);
  if (!code) return { error: 'That doesn’t look like one of our case or receipt numbers. Check your receipt or payment message.' };
  const { rows } = await db.query<OrderForHelp>(
    `SELECT l.id, l.code, b.name AS shop, l.payer_phone, l.status, l.amount, l.fee, l.paid_at, l.paystack_reference
     FROM payment_links l JOIN businesses b ON b.id = l.business_id WHERE l.code = $1`,
    [code]
  );
  const link = rows[0];
  if (!link || (internationalPhone(link.payer_phone ?? '') ?? link.payer_phone) !== phone) {
    return { error: 'We couldn’t find a payment with that number for that phone number.' };
  }
  const { rows: cases } = await db.query<{ code: string }>('SELECT code FROM refund_cases WHERE link_id = $1 ORDER BY id DESC LIMIT 1', [link.id]);
  if (cases[0]) return { case: (await caseByCode(cases[0].code))! };
  return { order: link };
}

/**
 * Proof of being the customer, for the choices that would let a seller off
 * the hook (keep it as a second order; the refund arrived). The phone number
 * and case number are NOT enough: the seller's alert contains both. Accepted:
 * the case's private token (only on the page the customer returns to after
 * paying, and in the private link shown there) or the reference of the second
 * payment (on the customer's Paystack receipt; never shown to the seller).
 */
export function customerCanAct(c: RefundCase, token?: string, reference?: string, failedAttempts = 0): boolean {
  const same = (a: string, b: string) => {
    const x = Buffer.from(a), y = Buffer.from(b);
    return x.length === y.length && crypto.timingSafeEqual(x, y);
  };
  if (token && c.customer_token && same(token, c.customer_token)) return true;
  // After repeated wrong guesses, only the private link works (stops guessing references).
  if (failedAttempts >= MAX_FAILED_PROOFS) return false;
  return Boolean(reference && same(reference.trim(), c.payment_reference));
}

/** Wrong references allowed per case before only the private link is accepted. */
export const MAX_FAILED_PROOFS = 10;

/** How many times someone tried to act on a case without valid proof. */
export async function failedProofs(caseId: number): Promise<number> {
  const { rows } = await db.query<{ n: string }>(
    `SELECT count(*) AS n FROM case_events WHERE case_id = $1 AND actor = 'customer' AND event LIKE 'Refused:%'`,
    [caseId]
  );
  return Number(rows[0].n);
}

/** The customer's private link to their case (works without a phone number). */
export const privateCaseUrl = (c: RefundCase) => `${publicUrl()}/help/case/${c.code}?t=${c.customer_token}`;

/** Refunds our service fee for a case (our own money), once. */
export async function refundFee(c: RefundCase, actor: 'system' | 'staff'): Promise<boolean> {
  if (c.fee_refunded_at || parseFloat(c.fee) <= 0) return true;
  try {
    await refundTransaction(c.payment_reference, parseFloat(c.fee));
    await db.query('UPDATE refund_cases SET fee_refunded_at = now() WHERE id = $1', [c.id]);
    await logEvent(c.id, actor, `Service fee of ${formatGHS(parseFloat(c.fee))} refunded to the customer through Paystack.`);
    return true;
  } catch (err) {
    await logEvent(c.id, actor, `Service fee refund failed: ${String(err).slice(0, 200)}`);
    await notifyStaff(`Fee refund failed for case ${c.code} (${c.payment_reference}): ${String(err).slice(0, 200)}. Refund ${formatGHS(parseFloat(c.fee))} in the Paystack dashboard.`);
    return false;
  }
}

/** Closes a case as resolved and refunds our fee (unless the customer kept the order). */
export async function resolveCase(c: RefundCase, actor: 'system' | 'customer' | 'staff', why: string): Promise<void> {
  const { rowCount } = await db.query(
    `UPDATE refund_cases SET status = 'resolved', resolved_at = now() WHERE id = $1 AND status NOT IN ('resolved', 'kept')`,
    [c.id]
  );
  if (!rowCount) return;
  await logEvent(c.id, actor, `Resolved: ${why}`);
  await refundFee(c, actor === 'customer' ? 'system' : actor);
}

export async function escalateCase(c: RefundCase, actor: 'system' | 'customer', why: string): Promise<void> {
  const { rowCount } = await db.query(
    `UPDATE refund_cases SET status = 'escalated' WHERE id = $1 AND status IN ('awaiting_vendor', 'vendor_sent')`,
    [c.id]
  );
  if (!rowCount) return;
  await logEvent(c.id, actor, `Escalated to Shop Ledger staff: ${why}`);
  const full = await caseByCode(c.code);
  await notifyStaff(
    `Case ${c.code} needs you: ${why}. ${full?.shop} (+${full?.owner_phone}); customer ${c.customer_name} +${c.customer_phone}; ` +
      `${formatGHS(parseFloat(c.vendor_share))} to return. Send STAFF CASE ${c.code}.`
  );
}

/** The seller says they've sent the money back. */
export async function vendorSent(businessId: number, code: string): Promise<RefundCase | null> {
  const { rows } = await db.query<RefundCase>(
    `UPDATE refund_cases SET status = 'vendor_sent', vendor_sent_at = now()
     WHERE code = $1 AND business_id = $2 AND status IN ('awaiting_vendor', 'escalated') RETURNING *`,
    [code.toUpperCase(), businessId]
  );
  if (rows[0]) await logEvent(rows[0].id, 'vendor', `Seller says ${formatGHS(parseFloat(rows[0].vendor_share))} was sent back to the customer.`);
  return rows[0] ?? null;
}

/**
 * The customer meant to buy twice: record the second payment as a second
 * order (stock goes down again, or a debt payment leaves them in credit). No
 * refund, no fee refund. Only while the seller hasn't sent money back.
 */
export async function keepAsSecondOrder(code: string): Promise<{ ok: boolean; message: string; ownerPhone?: string; note?: string }> {
  return withTransaction(async () => {
    const { rows } = await db.query<RefundCase>(`SELECT * FROM refund_cases WHERE code = $1 FOR UPDATE`, [code]);
    const c = rows[0];
    if (!c) return { ok: false, message: 'Case not found.' };
    if (c.status !== 'awaiting_vendor') {
      return { ok: false, message: c.status === 'kept' ? 'This was already kept as a second order.' : 'This can’t be changed now: the shop has already been asked to refund, or the case is closed.' };
    }
    const { rows: links } = await db.query<LinkRow>('SELECT * FROM payment_links WHERE id = $1', [c.link_id]);
    const link = links[0];
    const { rows: pay } = await db.query<{ raw: VerifiedTransaction }>('SELECT raw FROM payments WHERE reference = $1', [c.payment_reference]);
    if (!link || !pay[0]) return { ok: false, message: 'This order can no longer be changed. Please contact support.' };
    // The same customer as the first payment.
    const { rows: who } = await db.query<{ customer_id: number | null }>(
      // Only who the customer was, so an undone first sale still counts.
      link.kind === 'debt' ? 'SELECT $1::bigint AS customer_id' : 'SELECT customer_id FROM sales WHERE id = $1 -- includes voided',
      [link.kind === 'debt' ? link.customer_id : link.sale_id]
    );
    const customerId = who[0]?.customer_id;
    if (!customerId) return { ok: false, message: 'This order can no longer be changed. Please contact support.' };
    const rec = await recordLinkSale(link, pay[0].raw, customerId, link.payer_name);
    await db.query(`UPDATE refund_cases SET status = 'kept', resolved_at = now() WHERE id = $1`, [c.id]);
    await logEvent(c.id, 'customer', `Customer chose to keep the second payment as a second order${rec.saleId ? ` (Sale #${rec.saleId})` : ''}. No refund due.`);
    const { rows: b } = await db.query<{ phone: string }>('SELECT owner_whatsapp_number AS phone FROM businesses WHERE id = $1', [c.business_id]);
    return {
      ok: true,
      message: 'Done. Your second payment is now a second order, and the shop has been told.',
      ownerPhone: b[0].phone,
      note: `Case ${c.code} closed: the customer chose to keep the second payment as a second order. No refund is due.\n\n${rec.note}`,
    };
  });
}

/**
 * Daily rhythm for open cases (run every minute, acts on age): remind the
 * seller after 1 and 2 days, escalate to staff after RETURN_DAYS. A case the
 * seller marked as sent closes by itself if the customer doesn't dispute it
 * within 7 days.
 */
export async function reviewCases(): Promise<void> {
  const { rows } = await db.query<RefundCase & { owner_phone: string }>(
    `SELECT c.*, b.owner_whatsapp_number AS owner_phone FROM refund_cases c JOIN businesses b ON b.id = c.business_id
     WHERE c.status IN ('awaiting_vendor', 'vendor_sent')`
  );
  const days = (d: Date) => (Date.now() - new Date(d).getTime()) / 86_400_000;
  for (const c of rows) {
    try {
      if (c.status === 'vendor_sent') {
        if (c.vendor_sent_at && days(c.vendor_sent_at) >= 7) await resolveCase(c, 'system', 'seller sent the refund and the customer raised no problem within 7 days');
        continue;
      }
      const age = days(c.created_at);
      if (age >= RETURN_DAYS) {
        await escalateCase(c, 'system', `the seller has not confirmed returning the money after ${RETURN_DAYS} days`);
        continue;
      }
      if (age >= c.reminders + 1 && c.reminders < RETURN_DAYS - 1) {
        const { rowCount } = await db.query('UPDATE refund_cases SET reminders = reminders + 1 WHERE id = $1 AND reminders = $2', [c.id, c.reminders]);
        if (!rowCount) continue; // another server reminded
        await logEvent(c.id, 'system', `Reminder ${c.reminders + 1} sent to the seller.`);
        await sendWhatsAppMessage(c.owner_phone, {
          text: `Reminder: case ${c.code}. Please return ${formatGHS(parseFloat(c.vendor_share))} to ${c.customer_name ?? 'the customer'} (+${c.customer_phone}) by MoMo, then tap "Refund sent". If it isn't returned within ${RETURN_DAYS} days of the payment, Shop Ledger staff will step in.`,
          options: [{ id: `CASE SENT ${c.code}`, title: 'Refund sent' }, { id: `CASE ${c.code}`, title: 'View case' }],
        }).catch((err) => console.error('Case reminder failed:', err));
      }
    } catch (err) {
      console.error(`Reviewing case ${c.code} failed:`, err);
    }
  }
}

/** A case written out for the seller or staff. */
export async function caseDetails(c: RefundCase, forStaff: boolean): Promise<string> {
  const status: Record<RefundCase['status'], string> = {
    awaiting_vendor: 'Waiting for the seller to return the money',
    vendor_sent: 'Seller says the money was sent back; waiting for the customer',
    escalated: 'With Shop Ledger staff',
    resolved: 'Resolved',
    kept: 'Kept as a second order',
  };
  const events = await caseEvents(c.id);
  const when = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Accra', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d);
  return [
    `Case ${c.code}: ${status[c.status]}`,
    `Customer: ${c.customer_name ?? '-'}, +${c.customer_phone}`,
    `Paid twice: ${formatGHS(parseFloat(c.total))} (${c.channel ?? '-'}) · to return: ${formatGHS(parseFloat(c.vendor_share))} · our fee: ${formatGHS(parseFloat(c.fee))}${c.fee_refunded_at ? ' (refunded)' : ''}`,
    forStaff ? `Extra payment: ${c.payment_reference}\nFirst payment: ${c.original_reference ?? '-'}` : null,
    '',
    // Sellers never see payment references: the second one is the customer's proof (customerCanAct).
    ...events.map((e) => `${when(e.at)} · ${e.actor}: ${forStaff ? e.event : e.event.replace(/SL-[A-Za-z0-9]+-[0-9a-f]{8,32}/g, '(reference hidden)')}`),
  ]
    .filter((l) => l !== null)
    .join('\n');
}
