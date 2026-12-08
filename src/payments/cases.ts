import crypto from 'crypto';
import { db, withTransaction } from '../db/pool';
import { formatGHS, internationalPhone } from '../commands/parser';
import { sendWhatsAppMessage } from '../whatsapp/client';
import { channelName, refundTransaction, VerifiedTransaction } from './paystack';
import { publicUrl } from './pages';
import { itemText, linkCodeFromReference, linkItems, recordLinkSale, LinkRow } from './links';

// Refund cases for double payments, handled the way payment platforms do:
// the platform, not the seller, settles it. When one order is paid twice, the
// system already knows every fact (both payments confirmed by Paystack), so a
// case opens by itself and only the CUSTOMER is asked: refund, or keep it as a
// second order? No answer within 48 hours means refund. Shop Ledger refunds the
// whole second payment through Paystack from its own balance, tells the seller
// afterwards, and recovers the seller's share from their next online payments
// (a larger Shop Ledger share of the split; the customer pays the same).
// The seller is not involved while the case is open.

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
  total: string; // the second payment, as charged
  vendor_share: string; // the part that reached the seller (to recover)
  fee: string;
  channel: string | null;
  status: 'awaiting_customer' | 'refunding' | 'refunded' | 'kept' | 'escalated' | 'resolved' | 'awaiting_vendor' | 'vendor_sent';
  refund_due_at: Date | null;
  refunded_at: Date | null;
  recovered: string; // recovered so far from the seller's later payments
  resolved_at: Date | null;
  created_at: Date;
}
export type CaseWithShop = RefundCase & { shop: string; owner_phone: string };

/** How long the customer has to choose before the second payment is refunded automatically. */
export const DECIDE_HOURS = 48;

// No 0/O, 1/I/L: case codes are read out over the phone.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const newCaseCode = () => `R-${Array.from(crypto.randomBytes(6), (b) => ALPHABET[b % ALPHABET.length]).join('')}`;
export const isCaseCode = (s: string) => /^R-[A-HJ-NP-Z2-9]{6}$/.test(s.trim().toUpperCase());
const round2 = (n: number) => Math.round(n * 100) / 100;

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

/**
 * Opens a case for a second payment of an order already paid. Runs inside
 * completePayment's transaction. Nobody is messaged: the customer sees the
 * case on the page they return to; staff are only alerted on problems.
 */
export async function openCase(link: LinkRow, tx: VerifiedTransaction): Promise<RefundCase> {
  const total = tx.amount / 100;
  const share = parseFloat(link.amount);
  const fee = round2(total - share);
  let code = newCaseCode();
  for (let tries = 0; (await db.query('SELECT 1 FROM refund_cases WHERE code = $1', [code])).rows.length && tries < 5; tries++) code = newCaseCode();
  const { rows } = await db.query<RefundCase>(
    `INSERT INTO refund_cases (code, business_id, link_id, payment_reference, original_reference, customer_name, customer_phone, total, vendor_share, fee, channel,
                               customer_token, status, refund_due_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'awaiting_customer', now() + make_interval(hours => $13)) RETURNING *`,
    [code, link.business_id, link.id, tx.reference, link.paystack_reference, link.payer_name, internationalPhone(link.payer_phone) ?? link.payer_phone,
     total, share, fee, channelName(tx.channel), crypto.randomBytes(16).toString('base64url'), DECIDE_HOURS]
  );
  const c = rows[0];
  await logEvent(c.id, 'system', `Second payment confirmed by Paystack: ${tx.reference}, ${formatGHS(total)} (${channelName(tx.channel)}). Order already paid by ${link.paystack_reference}.`);
  await logEvent(c.id, 'system', `Customer asked to choose refund or keep; refunded automatically after ${DECIDE_HOURS} hours if no answer.`);
  return c;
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
 * Proof of being the customer, needed to keep the second payment as a second
 * order (which means no refund). The case number and phone are not enough:
 * anyone the customer has dealt with may know both. Accepted: the case's
 * private token (only on the page the customer returns to after paying, and
 * the private link shown there) or the second payment's reference (on the
 * customer's Paystack receipt; sellers' views hide references).
 */
export function customerCanAct(c: Pick<RefundCase, 'customer_token' | 'payment_reference'>, token?: string, reference?: string, failedAttempts = 0): boolean {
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

/** The seller's message once a double payment has been refunded. */
export function vendorRefundNotice(c: Pick<RefundCase, 'code' | 'customer_name' | 'total' | 'vendor_share'>, order: string, firstSale: string | null): string {
  return [
    `Duplicate payment refunded`,
    `Case ${c.code}`,
    `Order: ${order}${firstSale ? ` (Sale #${firstSale})` : ''}`,
    `Customer: ${c.customer_name ?? 'Customer'}`,
    `The customer paid twice for the same order. Shop Ledger has refunded the second payment of ${formatGHS(parseFloat(c.total))} to them.`,
    `Your share of that payment (${formatGHS(parseFloat(c.vendor_share))}) reached your account, so it will be deducted from your next online payments. No action is needed.`,
  ].join('\n');
}

/** Records that a case's second payment was refunded, and tells the seller. */
export async function markRefunded(c: RefundCase, actor: 'system' | 'customer' | 'staff', how: string): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE refund_cases SET status = 'refunded', refunded_at = now() WHERE id = $1 AND status IN ('refunding', 'awaiting_customer', 'escalated', 'awaiting_vendor', 'vendor_sent')`,
    [c.id]
  );
  if (!rowCount) return false;
  await logEvent(c.id, actor, `Second payment of ${formatGHS(parseFloat(c.total))} refunded to the customer (${how}). ${formatGHS(parseFloat(c.vendor_share))} to recover from the seller's next online payments.`);
  const { rows } = await db.query<LinkRow & { owner_phone: string }>(
    `SELECT l.*, b.owner_whatsapp_number AS owner_phone FROM payment_links l JOIN businesses b ON b.id = l.business_id WHERE l.id = $1`,
    [c.link_id]
  );
  const link = rows[0];
  if (link) {
    const saleNo = link.sale_id ? (await db.query<{ number: number }>('SELECT number FROM sales WHERE id = $1 -- includes voided', [link.sale_id])).rows[0]?.number : null;
    const message = vendorRefundNotice(c, await orderText(link), saleNo ? String(saleNo) : null);
    await sendWhatsAppMessage(link.owner_phone, { text: message, options: [{ id: `CASE ${c.code}`, title: 'View case' }] }).catch((err) =>
      console.error('Refund notice to seller failed:', err)
    );
  }
  return true;
}

/**
 * Refunds a case's whole second payment through Paystack, from Shop Ledger's
 * balance. A failure (e.g. too little balance) goes to staff.
 */
export async function refundCase(c: RefundCase, actor: 'system' | 'customer' | 'staff'): Promise<{ ok: boolean; message: string }> {
  // Claim the case before asking Paystack: of a simultaneous refund, "keep" or
  // automatic refund, only one wins (keepAsSecondOrder only acts on an
  // unclaimed case, and a second refund finds it already claimed).
  // ponytail: a crash between the claim and Paystack's answer leaves it 'refunding'; staff see it in STAFF CASES.
  const { rows: claimed } = await db.query<{ status: string }>(
    `UPDATE refund_cases SET status = 'refunding', refund_due_at = NULL
     WHERE id = $1 AND status IN ('awaiting_customer', 'escalated', 'awaiting_vendor', 'vendor_sent') RETURNING status`,
    [c.id]
  );
  if (!claimed.length) {
    const { rows } = await db.query<{ status: string }>('SELECT status FROM refund_cases WHERE id = $1', [c.id]);
    const now = rows[0]?.status;
    return {
      ok: false,
      message: now === 'refunding' ? 'Your refund is already being processed.'
        : now === 'refunded' || now === 'resolved' ? 'This payment has already been refunded.'
        : now === 'kept' ? 'This was kept as a second order, so there is nothing to refund.'
        : 'This case is closed.',
    };
  }
  try {
    await refundTransaction(c.payment_reference);
  } catch (err) {
    const why = String(err).slice(0, 200);
    await logEvent(c.id, actor, `Refund through Paystack failed: ${why}`);
    const { rowCount } = await db.query(`UPDATE refund_cases SET status = 'escalated' WHERE id = $1 AND status = 'refunding'`, [c.id]);
    if (rowCount) await logEvent(c.id, 'system', 'Escalated to Shop Ledger staff: the automatic refund failed.');
    await notifyStaff(`Refund failed for case ${c.code} (${c.payment_reference}, ${formatGHS(parseFloat(c.total))}): ${why}. Top up the Paystack balance and send STAFF REFUND ${c.code}, or refund in the Paystack dashboard and send STAFF RESOLVE ${c.code}.`);
    return { ok: false, message: 'We couldn’t complete the refund automatically, so our team is handling it and will make sure you are refunded.' };
  }
  // Paystack has refunded: the case must now say so. If it doesn't, a person must look.
  if (!(await markRefunded(c, actor, 'through Paystack'))) {
    await notifyStaff(`Case ${c.code}: Paystack refunded ${c.payment_reference}, but the case could not be marked refunded. Check it with STAFF CASE ${c.code}.`);
  }
  return { ok: true, message: 'Done. Your second payment is being refunded to the card or Mobile Money account you paid with.' };
}

/**
 * The customer meant to buy twice: record the second payment as a second
 * order (stock goes down again, or a debt payment leaves them in credit). No
 * refund. Only while the case is waiting for the customer.
 */
export async function keepAsSecondOrder(code: string): Promise<{ ok: boolean; message: string; ownerPhone?: string; note?: string }> {
  return withTransaction(async () => {
    const { rows } = await db.query<RefundCase>(`SELECT * FROM refund_cases WHERE code = $1 FOR UPDATE`, [code]);
    const c = rows[0];
    if (!c) return { ok: false, message: 'Case not found.' };
    if (c.status !== 'awaiting_customer' && c.status !== 'awaiting_vendor') {
      return { ok: false, message: c.status === 'kept' ? 'This was already kept as a second order.' : 'This can’t be changed now: the payment has already been refunded or the case is closed.' };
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
    await logEvent(c.id, 'customer', `Customer chose to keep the second payment as a second order${rec.saleNo ? ` (Sale #${rec.saleNo})` : ''}. No refund due.`);
    const { rows: b } = await db.query<{ phone: string }>('SELECT owner_whatsapp_number AS phone FROM businesses WHERE id = $1', [c.business_id]);
    return {
      ok: true,
      message: 'Done. Your second payment is now a second order, and the shop has been told.',
      ownerPhone: b[0].phone,
      note: `${rec.note}\n(The customer paid for this order twice on purpose: case ${c.code}.)`,
    };
  });
}

/** Closes a case by hand (staff), e.g. after refunding in the Paystack dashboard. */
export async function resolveCase(c: RefundCase, why: string): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE refund_cases SET status = 'resolved', resolved_at = now(), refunded_at = COALESCE(refunded_at, now()) WHERE id = $1 AND status NOT IN ('resolved', 'kept')`,
    [c.id]
  );
  if (rowCount) await logEvent(c.id, 'staff', `Resolved: ${why}`);
  return Boolean(rowCount);
}

// --- Recovering refunds from the seller's next online payments ---

/** What a seller still owes Shop Ledger for refunds it paid on their behalf. */
export async function recoveryOwed(businessId: number): Promise<number> {
  const { rows } = await db.query<{ owed: string }>(
    `SELECT COALESCE(SUM(vendor_share - recovered), 0) AS owed FROM refund_cases
     WHERE business_id = $1 AND status IN ('refunded', 'resolved') AND refunded_at IS NOT NULL AND vendor_share > recovered`,
    [businessId]
  );
  return parseFloat(rows[0].owed);
}

/**
 * How much of one payment to take for recovery: what's still owed, less what
 * open checkouts (started in the last 30 minutes) have already set aside, and
 * never more than the seller's price. Pure, for testing.
 */
export const recoveryFor = (owed: number, reserved: number, price: number) => round2(Math.max(0, Math.min(owed - reserved, price)));

/** The recovery to build into a new checkout for this link (0 for plans). */
export async function recoveryForCheckout(businessId: number, linkId: string, price: number): Promise<number> {
  const owed = await recoveryOwed(businessId);
  if (owed <= 0) return 0;
  const { rows } = await db.query<{ reserved: string }>(
    `SELECT COALESCE(SUM(recovery), 0) AS reserved FROM payment_links
     WHERE business_id = $1 AND id <> $2 AND status = 'open' AND recovery > 0 AND checkout_at > now() - interval '30 minutes'`,
    [businessId, linkId]
  );
  return recoveryFor(owed, parseFloat(rows[0].reserved), price);
}

/**
 * After a payment that included a recovery: apply it to the seller's oldest
 * refunded cases first, record it in their books as a deduction (an expense,
 * so their cash adds up), and return a line for their payment alert. Runs in
 * completePayment's transaction.
 */
export async function applyRecovery(businessId: number, amount: number, reference: string): Promise<string | null> {
  if (amount <= 0) return null;
  const { rows } = await db.query<RefundCase>(
    `SELECT * FROM refund_cases WHERE business_id = $1 AND status IN ('refunded', 'resolved') AND refunded_at IS NOT NULL AND vendor_share > recovered
     ORDER BY refunded_at FOR UPDATE`,
    [businessId]
  );
  let left = amount;
  const codes: string[] = [];
  for (const c of rows) {
    if (left <= 0) break;
    const take = round2(Math.min(left, parseFloat(c.vendor_share) - parseFloat(c.recovered)));
    await db.query('UPDATE refund_cases SET recovered = recovered + $2 WHERE id = $1', [c.id, take]);
    await logEvent(c.id, 'system', `${formatGHS(take)} recovered from the seller's payment ${reference}.`);
    if (round2(parseFloat(c.recovered) + take) >= parseFloat(c.vendor_share)) {
      await db.query(`UPDATE refund_cases SET status = 'resolved', resolved_at = now() WHERE id = $1`, [c.id]);
      await logEvent(c.id, 'system', 'Fully recovered. Case closed.');
    }
    codes.push(c.code);
    left = round2(left - take);
  }
  const applied = round2(amount - left);
  if (left > 0) {
    // Two checkouts set aside the same amount at once: the seller paid back too much.
    await notifyStaff(`Over-recovery of ${formatGHS(left)} from business ${businessId} (payment ${reference}). Pay it back to the seller.`);
  }
  await db.query(
    `INSERT INTO expenses (business_id, description, amount, raw_message) VALUES ($1, $2, $3, $4)`,
    [businessId, `Deducted by Shop Ledger: duplicate-payment refund (${codes.join(', ') || 'refund'})`, amount, `RECOVERY ${reference}`]
  );
  const still = await recoveryOwed(businessId);
  return `${formatGHS(amount)} was deducted from this payment towards refund case${codes.length > 1 ? 's' : ''} ${codes.join(', ')}${applied < amount ? '' : ''}. ${still > 0 ? `Still to recover: ${formatGHS(still)}.` : 'Fully recovered.'}`;
}

/** Every minute: refund cases whose 48 hours have passed without an answer. */
export async function reviewCases(): Promise<void> {
  const { rows } = await db.query<RefundCase>(`SELECT * FROM refund_cases WHERE status = 'awaiting_customer' AND refund_due_at <= now()`);
  for (const c of rows) {
    try {
      // Claim it first so two servers don't both refund.
      const { rowCount } = await db.query(`UPDATE refund_cases SET refund_due_at = NULL WHERE id = $1 AND refund_due_at IS NOT NULL`, [c.id]);
      if (!rowCount) continue;
      await logEvent(c.id, 'system', `No answer from the customer within ${DECIDE_HOURS} hours: refunding.`);
      await refundCase(c, 'system');
    } catch (err) {
      console.error(`Refunding case ${c.code} failed:`, err);
    }
  }
}

/** A case written out for the seller or staff. */
export async function caseDetails(c: RefundCase, forStaff: boolean): Promise<string> {
  const status: Record<RefundCase['status'], string> = {
    awaiting_customer: 'Waiting for the customer to choose refund or keep',
    refunding: 'Refund being processed',
    refunded: 'Refunded to the customer; recovering from your next payments',
    kept: 'Kept as a second order',
    escalated: 'With Shop Ledger staff',
    resolved: 'Closed',
    awaiting_vendor: 'Waiting',
    vendor_sent: 'Waiting',
  };
  const events = await caseEvents(c.id);
  const when = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Accra', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d);
  const share = parseFloat(c.vendor_share), got = parseFloat(c.recovered);
  return [
    `Case ${c.code}: ${status[c.status]}`,
    `Customer: ${c.customer_name ?? '-'}${forStaff ? `, +${c.customer_phone}` : ''}`,
    `Paid twice: ${formatGHS(parseFloat(c.total))} (${c.channel ?? '-'}) · seller's share: ${formatGHS(share)}`,
    c.refunded_at ? `Recovered: ${formatGHS(got)} of ${formatGHS(share)}` : null,
    forStaff ? `Extra payment: ${c.payment_reference}\nFirst payment: ${c.original_reference ?? '-'}` : null,
    '',
    // Sellers never see payment references: the second one is the customer's proof (customerCanAct).
    ...events.map((e) => `${when(e.at)} · ${e.actor}: ${forStaff ? e.event : e.event.replace(/SL-[A-Za-z0-9]+-[0-9a-f]{8,32}/g, '(reference hidden)')}`),
  ]
    .filter((l) => l !== null)
    .join('\n');
}
