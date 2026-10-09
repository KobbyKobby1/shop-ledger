import crypto from 'crypto';
import { db, withTransaction } from '../db/pool';
import { adjustStock } from '../db/products';
import { getBalance } from '../db/credit';
import { closestMatch, formatGHS, internationalPhone } from '../commands/parser';
import { sendWhatsAppMessage } from '../whatsapp/client';
import { channelName, serviceFee, VerifiedTransaction } from './paystack';

/** The public address payment pages are served from (an ngrok URL in development). */
export const publicUrl = () => (process.env.PUBLIC_URL ?? `http://localhost:${process.env.PORT ?? 3000}`).replace(/\/$/, '');
export const linkUrl = (code: string) => `${publicUrl()}/p/${code}`;

export interface PaymentLink {
  id: string;
  code: string;
  business_id: number;
  kind: 'sale' | 'debt';
  product_id: number | null;
  product_name: string | null;
  quantity: string | null;
  price_label: string | null;
  customer_id: number | null;
  amount: string; // the vendor's price
  fee: string; // the service fee, paid by the customer on top
  status: 'open' | 'paid';
  paystack_reference: string | null;
}

// 10 characters from 62 = about 8e17 possibilities: links can't be guessed.
const ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const newCode = () => Array.from(crypto.randomBytes(10), (b) => ALPHABET[b % ALPHABET.length]).join('');

export async function createSaleLink(
  businessId: number,
  item: { productId: number; productName: string; quantity: number; label: string | null; amount: number }
): Promise<string> {
  const code = newCode();
  await db.query(
    `INSERT INTO payment_links (code, business_id, kind, product_id, product_name, quantity, price_label, amount, fee)
     VALUES ($1, $2, 'sale', $3, $4, $5, $6, $7, $8)`,
    [code, businessId, item.productId, item.productName, item.quantity, item.label, item.amount, serviceFee(item.amount)]
  );
  return code;
}

/** A link for what a customer owes right now; reuses their open debt link if the amount hasn't changed. */
export async function debtLink(businessId: number, customerId: number, amount: number): Promise<string> {
  const { rows } = await db.query<{ code: string }>(
    `SELECT code FROM payment_links
     WHERE business_id = $1 AND kind = 'debt' AND customer_id = $2 AND status = 'open' AND amount = $3
     ORDER BY id DESC LIMIT 1`,
    [businessId, customerId, amount]
  );
  if (rows[0]) return rows[0].code;
  const code = newCode();
  await db.query(
    `INSERT INTO payment_links (code, business_id, kind, customer_id, amount, fee) VALUES ($1, $2, 'debt', $3, $4, $5)`,
    [code, businessId, customerId, amount, serviceFee(amount)]
  );
  return code;
}

export async function findLink(code: string): Promise<
  | (PaymentLink & {
      business_name: string;
      subaccount: string | null;
      customer_name: string | null;
      customer_phone: string | null;
      payer_name: string | null;
      paid_at: Date | null;
    })
  | null
> {
  const { rows } = await db.query(
    `SELECT l.*, b.name AS business_name, b.paystack_subaccount AS subaccount, c.name AS customer_name, c.phone AS customer_phone
     FROM payment_links l JOIN businesses b ON b.id = l.business_id LEFT JOIN customers c ON c.id = l.customer_id
     WHERE l.code = $1`,
    [code]
  );
  return rows[0] ?? null;
}

/** Saves who is paying and the Paystack reference, just before sending them to checkout. */
export async function startPayment(code: string, payer: { name: string; phone: string; email: string | null }, reference: string) {
  await db.query(
    `UPDATE payment_links SET payer_name = $2, payer_phone = $3, payer_email = $4, paystack_reference = $5
     WHERE code = $1 AND status = 'open'`,
    [code, payer.name, payer.phone, payer.email, reference]
  );
}

/**
 * Records a payment Paystack has confirmed — exactly once, however many times
 * it's reported (webhook + the customer's return trip both call this). The
 * amount and currency must match the link, or nothing is recorded.
 * Returns 'recorded', 'already' (reported before) or 'rejected' (not paid,
 * unknown reference, or the amount/currency doesn't match).
 */
export async function completePayment(tx: VerifiedTransaction): Promise<'recorded' | 'already' | 'rejected'> {
  if (tx.status !== 'success') return 'rejected';

  const result = await withTransaction(async () => {
    // FOR UPDATE: a second report waits here, then sees status 'paid' and stops.
    const { rows } = await db.query<PaymentLink & { payer_name: string; payer_phone: string; payer_email: string | null }>(
      'SELECT * FROM payment_links WHERE paystack_reference = $1 FOR UPDATE',
      [tx.reference]
    );
    const link = rows[0];
    if (!link) return { outcome: 'rejected' as const };
    if (link.status === 'paid') return { outcome: 'already' as const };
    // The customer pays the vendor's price plus the service fee.
    const expected = Math.round((parseFloat(link.amount) + parseFloat(link.fee)) * 100);
    if (tx.currency !== 'GHS' || tx.amount !== expected) {
      console.error(`Payment ${tx.reference}: Paystack reported ${tx.currency} ${tx.amount / 100}, link expects GHS ${expected / 100}`);
      return { outcome: 'rejected' as const };
    }

    // A debt link already knows its customer; a sale link saves whoever paid.
    const payer = link.customer_id
      ? { id: link.customer_id, name: link.payer_name }
      : await upsertPayer(link.business_id, link.payer_name, link.payer_phone, link.payer_email);
    const customerId = payer.id;
    // "Ama Mensah (saved as Ama)" when the saved name differs from what they typed.
    const who = payer.name.toLowerCase() === link.payer_name.toLowerCase() ? link.payer_name : `${link.payer_name} (saved as ${payer.name})`;
    const method = channelName(tx.channel);
    const amount = parseFloat(link.amount);
    let note: string;

    if (link.kind === 'sale') {
      const quantity = parseFloat(link.quantity ?? '1');
      if (link.product_id) await adjustStock(link.product_id, -quantity);
      const { rows: sale } = await db.query<{ id: string }>(
        `INSERT INTO sales (business_id, customer_id, product_id, product_name_raw, amount, quantity, payment_method, price_label, raw_message)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [link.business_id, customerId, link.product_id, link.product_name, amount, quantity, method, link.price_label, `PAYLINK ${link.code} ${tx.reference}`]
      );
      await db.query(`UPDATE payment_links SET status = 'paid', paid_at = now(), sale_id = $2 WHERE id = $1`, [link.id, sale[0].id]);
      const what = `${quantity !== 1 ? `${quantity} ` : ''}${link.product_name}${link.price_label ? ` (${link.price_label})` : ''}`;
      note = `✅ ${who} paid ${formatGHS(amount)} for ${what} (${method}).\nSale #${sale[0].id} recorded and stock updated. Their number is saved.`;
    } else {
      const { rows: payment } = await db.query<{ id: string }>(
        `INSERT INTO credit_payments (business_id, customer_id, amount, raw_message) VALUES ($1, $2, $3, $4) RETURNING id`,
        [link.business_id, customerId, amount, `PAYLINK ${link.code} ${tx.reference}`]
      );
      await db.query(`UPDATE payment_links SET status = 'paid', paid_at = now(), credit_payment_id = $2 WHERE id = $1`, [link.id, payment[0].id]);
      const left = await getBalance(link.business_id, customerId);
      note = `✅ ${who} paid ${formatGHS(amount)} of what they owe (${method}).\nPayment #${payment[0].id} recorded. ${left > 0 ? `Still owes ${formatGHS(left)}.` : 'All paid up.'}`;
    }

    const { rows: owner } = await db.query<{ phone: string }>('SELECT owner_whatsapp_number AS phone FROM businesses WHERE id = $1', [link.business_id]);
    return { outcome: 'recorded' as const, ownerPhone: owner[0].phone, note };
  });

  // Tell the vendor after the records are safely saved.
  // ponytail: plain text only reaches owners who messaged the bot in the last 24h;
  // a "payment received" template (like the summary one) is needed for the rest.
  if (result.outcome === 'recorded') {
    await sendWhatsAppMessage(result.ownerPhone!, result.note!).catch((err) => console.error('Payment notice failed:', err));
  }
  return result.outcome;
}

/**
 * The paying customer, with the details they typed. A saved customer with the
 * same phone is only reused when the names agree ("Ama Mensah" = saved "Ama",
 * or a close spelling): families share phones, and a payment from Ama mustn't
 * land in Efua's history. Otherwise the payer is matched by exact name, or added.
 */
async function upsertPayer(businessId: number, name: string, phone: string, email: string | null): Promise<{ id: number; name: string }> {
  const intl = internationalPhone(phone) ?? phone;
  const firstWord = (s: string) => s.trim().toLowerCase().split(/\s+/)[0];
  const { rows: samePhone } = await db.query<{ id: number; name: string }>(
    'SELECT id, name FROM customers WHERE business_id = $1 AND phone = $2',
    [businessId, intl]
  );
  const match =
    samePhone.find((c) => c.name.toLowerCase() === name.toLowerCase()) ??
    samePhone.find((c) => firstWord(c.name) === firstWord(name)) ??
    samePhone.find((c) => closestMatch(name, [c.name]) !== null);
  if (match) {
    if (email) await db.query('UPDATE customers SET email = COALESCE(email, $2) WHERE id = $1', [match.id, email]);
    return match;
  }
  const { rows } = await db.query<{ id: number; name: string }>(
    `INSERT INTO customers (business_id, name, phone, email) VALUES ($1, $2, $3, $4)
     ON CONFLICT (business_id, name) DO UPDATE
       SET phone = COALESCE(customers.phone, EXCLUDED.phone), email = COALESCE(customers.email, EXCLUDED.email)
     RETURNING id, name`,
    [businessId, name, intl, email]
  );
  return rows[0];
}
