import crypto from 'crypto';
import { db, withTransaction } from '../db/pool';
import { adjustStock } from '../db/products';
import { getBalance } from '../db/credit';
import { clearPromise } from '../db/promises';
import { closestMatch, formatGHS, internationalPhone } from '../commands/parser';
import { notifyOwner } from '../whatsapp/notify';
import { sendWhatsAppMessage } from '../whatsapp/client';
import { formatDate } from '../billing/plan';
import { channelName, serviceFee, VerifiedTransaction } from './paystack';

/** The public address payment pages are served from (an ngrok URL in development). */
export { publicUrl } from './pages';
import { publicUrl } from './pages';
export const linkUrl = (code: string) => `${publicUrl()}/p/${code}`;

export interface PaymentLink {
  id: string;
  code: string;
  business_id: number;
  kind: 'sale' | 'debt' | 'cart' | 'subscription';
  product_id: number | null;
  product_name: string | null;
  quantity: string | null;
  price_label: string | null;
  customer_id: number | null;
  amount: string; // the vendor's price
  fee: string; // the service fee, paid by the customer on top
  status: 'open' | 'paid';
  paystack_reference: string | null;
  note: string | null; // storefront orders: where to deliver
  checkout_url: string | null; // the Paystack checkout last opened, reused for a few minutes
  checkout_at: Date | null;
}

/** One line of a storefront order. */
export interface CartItem {
  productId: number | null;
  productName: string;
  label: string | null;
  quantity: number;
  unitPrice: number;
}

/** "2 × jollof (large)" */
export const itemText = (i: Pick<CartItem, 'productName' | 'label' | 'quantity'>) =>
  `${i.quantity !== 1 ? `${i.quantity} × ` : ''}${i.productName}${i.label ? ` (${i.label})` : ''}`;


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

/** "SL-<code>-<hex>" (every checkout reference we create) -> the link's code, or null. */
export function linkCodeFromReference(reference: string): string | null {
  return reference.match(/^SL-([A-Za-z0-9]{10})-[0-9a-f]{8}$/)?.[1] ?? null;
}

/**
 * Same shop, same items, same note, same phone = the same order. Lets a
 * customer who taps Pay twice (or goes back and pays again) reuse one link.
 */
export const cartKey = (items: CartItem[], note: string | null, phone: string) =>
  crypto
    .createHash('sha256')
    .update(JSON.stringify([phone, note ?? '', [...items].map((i) => [i.productId, i.label, i.quantity, i.unitPrice]).sort()]))
    .digest('hex')
    .slice(0, 32);

/**
 * A storefront order: several items, paid in one go. Prices come from the
 * shop's list, never the page. Created only when the customer taps Pay (the
 * shop page's Continue saves nothing); the same order from the same phone in
 * the last 10 minutes reuses its link instead of making another.
 */
export async function cartLinkFor(businessId: number, items: CartItem[], note: string | null, phone: string): Promise<string> {
  const key = cartKey(items, note, phone);
  const { rows: open } = await db.query<{ code: string }>(
    // A paid one counts too: Back + Pay again then shows the receipt, not a second charge.
    `SELECT code FROM payment_links WHERE business_id = $1 AND cart_key = $2 AND status IN ('open', 'paid')
     AND created_at > now() - interval '10 minutes' ORDER BY id DESC LIMIT 1`,
    [businessId, key]
  );
  if (open[0]) return open[0].code;
  const code = newCode();
  const amount = Math.round(items.reduce((sum, i) => sum + i.quantity * i.unitPrice, 0) * 100) / 100;
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO payment_links (code, business_id, kind, amount, fee, note, cart_key) VALUES ($1, $2, 'cart', $3, $4, $5, $6) RETURNING id`,
    [code, businessId, amount, serviceFee(amount), note, key]
  );
  for (const i of items) {
    await db.query(
      `INSERT INTO payment_link_items (link_id, product_id, product_name, price_label, quantity, unit_price) VALUES ($1, $2, $3, $4, $5, $6)`,
      [rows[0].id, i.productId, i.productName, i.label, i.quantity, i.unitPrice]
    );
  }
  return code;
}

/** A month of the seller's own plan. The money is the platform's: no split, no fee. Reuses a recent open one. */
export async function subscriptionLink(businessId: number, price: number): Promise<string> {
  const { rows } = await db.query<{ code: string }>(
    `SELECT code FROM payment_links WHERE business_id = $1 AND kind = 'subscription' AND status = 'open' AND amount = $2
     AND created_at > now() - interval '7 days' ORDER BY id DESC LIMIT 1`,
    [businessId, price]
  );
  if (rows[0]) return rows[0].code;
  const code = newCode();
  await db.query(`INSERT INTO payment_links (code, business_id, kind, amount, fee) VALUES ($1, $2, 'subscription', $3, 0)`, [code, businessId, price]);
  return code;
}

export async function linkItems(linkId: string): Promise<CartItem[]> {
  const { rows } = await db.query<{ product_id: string | null; product_name: string; price_label: string | null; quantity: string; unit_price: string }>(
    'SELECT product_id, product_name, price_label, quantity, unit_price FROM payment_link_items WHERE link_id = $1 ORDER BY id',
    [linkId]
  );
  return rows.map((r) => ({
    productId: r.product_id === null ? null : Number(r.product_id),
    productName: r.product_name,
    label: r.price_label,
    quantity: parseFloat(r.quantity),
    unitPrice: parseFloat(r.unit_price),
  }));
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
      payer_phone: string | null;
      payer_email: string | null;
      paid_at: Date | null;
      owner_phone: string;
    })
  | null
> {
  const { rows } = await db.query(
    `SELECT l.*, b.name AS business_name, b.paystack_subaccount AS subaccount, b.owner_whatsapp_number AS owner_phone,
            c.name AS customer_name, c.phone AS customer_phone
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
    // Found by the checkout's own reference, or, for an EARLIER checkout of the
    // same link (the customer went back, changed their details, then approved
    // the first MoMo prompt), by the link code inside the reference.
    // FOR UPDATE: a second report waits here, then sees status 'paid' and stops.
    const code = linkCodeFromReference(tx.reference);
    const { rows } = await db.query<PaymentLink & { payer_name: string; payer_phone: string; payer_email: string | null }>(
      'SELECT * FROM payment_links WHERE paystack_reference = $1 OR code = $2 ORDER BY (paystack_reference = $1) DESC LIMIT 1 FOR UPDATE',
      [tx.reference, code]
    );
    const link = rows[0];
    if (!link) {
      console.error(`Payment ${tx.reference}: Paystack says it was paid, but it matches no payment link. Check the Paystack dashboard.`);
      return { outcome: 'rejected' as const };
    }
    if (link.status === 'paid') {
      if (link.paystack_reference === tx.reference) return { outcome: 'already' as const };
      // Two different checkouts of one link were BOTH paid: record nothing new.
      // Sellers have no Paystack account (their share reaches their MoMo or
      // bank through a subaccount of ours), so the seller sends their share
      // back by MoMo, and the platform refunds its service fee from its own
      // Paystack dashboard (logged below).
      // ponytail: manual; automate with Paystack's refund API once Paystack confirms
      // how refunds on split payments are debited (platform balance vs subaccount).
      const price = parseFloat(link.amount);
      const fee = Math.round((tx.amount / 100 - price) * 100) / 100;
      console.error(
        `DOUBLE PAYMENT: ${tx.reference} on link ${link.code} (already paid by ${link.paystack_reference}). ` +
          `Seller asked to return ${formatGHS(price)} by MoMo to ${link.payer_phone}; refund the ${formatGHS(fee)} service fee to the customer in the Paystack dashboard.`
      );
      const { rows: o } = await db.query<{ phone: string }>('SELECT owner_whatsapp_number AS phone FROM businesses WHERE id = $1', [link.business_id]);
      return {
        outcome: 'already' as const,
        duplicate: {
          ownerPhone: o[0].phone,
          note: [
            `⚠️ ${link.payer_name ?? 'A customer'} paid twice for the same order by mistake.`,
            `The first payment is recorded. The second one also reached your account, so please send ${formatGHS(price)} back to them by MoMo: +${link.payer_phone}.`,
            `Shop Ledger will refund them the service fee. Questions? Send SUPPORT.`,
          ].join('\n'),
        },
      };
    }
    // An earlier checkout was the one paid: keep its reference on the link.
    if (link.paystack_reference !== tx.reference) {
      await db.query('UPDATE payment_links SET paystack_reference = $2 WHERE id = $1', [link.id, tx.reference]);
    }
    // The customer pays the vendor's price plus the service fee.
    const expected = Math.round((parseFloat(link.amount) + parseFloat(link.fee)) * 100);
    if (tx.currency !== 'GHS' || tx.amount !== expected) {
      console.error(`Payment ${tx.reference}: Paystack reported ${tx.currency} ${tx.amount / 100}, link expects GHS ${expected / 100}`);
      return { outcome: 'rejected' as const };
    }

    const ownerOf = async () =>
      (await db.query<{ phone: string }>('SELECT owner_whatsapp_number AS phone FROM businesses WHERE id = $1', [link.business_id])).rows[0].phone;

    // The seller paying for their own plan: a month from whichever is later,
    // now or the end of what they already have (unused trial days aren't lost).
    if (link.kind === 'subscription') {
      const { rows: plan } = await db.query<{ paid_until: Date }>(
        `UPDATE businesses
         SET paid_until = GREATEST(now(), trial_ends_at, COALESCE(paid_until, now())) + interval '1 month',
             plan_price = COALESCE(plan_price, $2)
         WHERE id = $1 RETURNING paid_until`,
        [link.business_id, link.amount]
      );
      await db.query(`UPDATE payment_links SET status = 'paid', paid_at = now() WHERE id = $1`, [link.id]);
      const until = formatDate(plan[0].paid_until);
      return {
        outcome: 'recorded' as const,
        ownerPhone: await ownerOf(),
        note: `✅ Thank you! Your Shop Ledger plan is paid until ${until}.`,
        template: { kind: 'plan' as const, params: [`paid until ${until}`] },
      };
    }

    // A debt link already knows its customer; a sale or order saves whoever paid.
    const payer = link.customer_id
      ? { id: link.customer_id, name: link.payer_name }
      : await upsertPayer(link.business_id, link.payer_name, link.payer_phone, link.payer_email);
    const customerId = payer.id;
    // "Ama Mensah (saved as Ama)" when the saved name differs from what they typed.
    const who = payer.name.toLowerCase() === link.payer_name.toLowerCase() ? link.payer_name : `${link.payer_name} (saved as ${payer.name})`;
    const method = channelName(tx.channel);
    const amount = parseFloat(link.amount);
    let note: string;
    let what: string;
    let receiptFor: string | null = null; // a sale id, for the [Send receipt] button

    if (link.kind === 'cart') {
      // A storefront order: one sale per item, all for this customer.
      const items = await linkItems(link.id);
      const ids: string[] = [];
      for (const i of items) {
        if (i.productId) await adjustStock(i.productId, -i.quantity);
        const { rows: sale } = await db.query<{ id: string }>(
          `INSERT INTO sales (business_id, customer_id, product_id, product_name_raw, amount, quantity, payment_method, price_label, raw_message)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
          [link.business_id, customerId, i.productId, i.productName, Math.round(i.quantity * i.unitPrice * 100) / 100, i.quantity, method, i.label, `PAYLINK ${link.code} ${tx.reference}`]
        );
        ids.push(sale[0].id);
      }
      await db.query(`UPDATE payment_links SET status = 'paid', paid_at = now(), sale_id = $2 WHERE id = $1`, [link.id, ids[0]]);
      receiptFor = ids[0];
      what = items.map(itemText).join(', ');
      note = [
        `🛒 New order! ${who} paid ${formatGHS(amount)} (${method})`,
        what,
        `Call them: +${internationalPhone(link.payer_phone) ?? link.payer_phone}`,
        link.note ? `Deliver to: ${link.note}` : null,
        `Sale${ids.length > 1 ? 's' : ''} ${ids.map((id) => `#${id}`).join(', ')} recorded and stock updated.`,
      ]
        .filter(Boolean)
        .join('\n');
      if (link.note) what += `, deliver to ${link.note}`;
    } else if (link.kind === 'sale') {
      const quantity = parseFloat(link.quantity ?? '1');
      if (link.product_id) await adjustStock(link.product_id, -quantity);
      const { rows: sale } = await db.query<{ id: string }>(
        `INSERT INTO sales (business_id, customer_id, product_id, product_name_raw, amount, quantity, payment_method, price_label, raw_message)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [link.business_id, customerId, link.product_id, link.product_name, amount, quantity, method, link.price_label, `PAYLINK ${link.code} ${tx.reference}`]
      );
      await db.query(`UPDATE payment_links SET status = 'paid', paid_at = now(), sale_id = $2 WHERE id = $1`, [link.id, sale[0].id]);
      receiptFor = sale[0].id;
      what = `${quantity !== 1 ? `${quantity} ` : ''}${link.product_name}${link.price_label ? ` (${link.price_label})` : ''}`;
      note = `✅ ${who} paid ${formatGHS(amount)} for ${what} (${method}).\nSale #${sale[0].id} recorded and stock updated. Their number is saved.`;
    } else {
      const { rows: payment } = await db.query<{ id: string }>(
        `INSERT INTO credit_payments (business_id, customer_id, amount, raw_message) VALUES ($1, $2, $3, $4) RETURNING id`,
        [link.business_id, customerId, amount, `PAYLINK ${link.code} ${tx.reference}`]
      );
      await db.query(`UPDATE payment_links SET status = 'paid', paid_at = now(), credit_payment_id = $2 WHERE id = $1`, [link.id, payment[0].id]);
      const left = await getBalance(link.business_id, customerId);
      if (left <= 0) await clearPromise(customerId);
      what = 'what they owe';
      note = `✅ ${who} paid ${formatGHS(amount)} of what they owe (${method}).\nPayment #${payment[0].id} recorded. ${left > 0 ? `Still owes ${formatGHS(left)}.` : 'All paid up.'}`;
    }

    return {
      outcome: 'recorded' as const,
      ownerPhone: await ownerOf(),
      note,
      receiptFor,
      template: { kind: 'payment' as const, params: [link.payer_name, formatGHS(amount), what] },
    };
  });

  // Tell the vendor after the records are safely saved: a plain message inside
  // WhatsApp's 24h window, the approved template outside it.
  if ('duplicate' in result && result.duplicate) {
    await sendWhatsAppMessage(result.duplicate.ownerPhone, result.duplicate.note).catch((err) => console.error('Double-payment notice failed:', err));
  }
  if (result.outcome === 'recorded') {
    const receipt = 'receiptFor' in result && result.receiptFor ? [{ id: `RECEIPT ${result.receiptFor}`, title: 'Send receipt' }] : undefined;
    await notifyOwner(result.ownerPhone!, { text: result.note!, options: receipt }, result.template!).catch((err) => console.error('Payment notice failed:', err));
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
