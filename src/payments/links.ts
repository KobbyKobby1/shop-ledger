import crypto from 'crypto';
import { db, withTransaction } from '../db/pool';
import { adjustStock } from '../db/products';
import { getBalance } from '../db/credit';
import { clearPromise } from '../db/promises';
import { subscribe } from '../db/alerts';
import { closestMatch, formatGHS, internationalPhone } from '../commands/parser';
import { notifyOwner } from '../whatsapp/notify';
import { applyRecovery, notifyStaff, openCase } from './cases';
import { PERIOD_INTERVAL, PERIOD_NAME, Period, formatDate, listPrice } from '../billing/plan';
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
  sale_id: string | null; // the (first) sale this link recorded
  credit_payment_id: string | null;
  recovery: string; // part of this payment kept by Shop Ledger to recover a refund (see cases.ts)
  checkout_url: string | null; // the Paystack checkout last opened, reused for a few minutes
  checkout_at: Date | null;
  plan_period: Period | null; // subscription links: how much Pro it buys (null = a month)
  save_card: boolean; // subscription links: the card choice of the last checkout (decides reuse; consent itself rides on each payment)
  alerts_opt_in: boolean; // sales and orders: the payer ticked "send me new stock" (counts once paid)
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
  // 32 hex characters since references became proof in refund cases; 8 on older ones.
  return reference.match(/^SL-([A-Za-z0-9]{10})-(?:[0-9a-f]{32}|[0-9a-f]{8})$/)?.[1] ?? null;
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
    `SELECT code FROM payment_links WHERE business_id = $1 AND cart_key = $2
     AND ((status = 'open' AND created_at > now() - interval '10 minutes')
       OR (status = 'paid' AND paid_at > now() - interval '3 minutes'))
     ORDER BY id DESC LIMIT 1`,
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

/** A week, month or 3 months of the seller's own Pro plan. The money is the platform's: no split, no fee. Reuses a recent open one. */
export async function subscriptionLink(businessId: number, price: number, period: Period = 'month'): Promise<string> {
  const { rows } = await db.query<{ code: string }>(
    `SELECT code FROM payment_links WHERE business_id = $1 AND kind = 'subscription' AND status = 'open' AND amount = $2
     AND COALESCE(plan_period, 'month') = $3 AND created_at > now() - interval '7 days' ORDER BY id DESC LIMIT 1`,
    [businessId, price, period]
  );
  if (rows[0]) return rows[0].code;
  const code = newCode();
  await db.query(`INSERT INTO payment_links (code, business_id, kind, amount, fee, plan_period) VALUES ($1, $2, 'subscription', $3, 0, $4)`, [
    code,
    businessId,
    price,
    period,
  ]);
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
      payments_paused: boolean;
      shop_slug: string | null;
    })
  | null
> {
  const { rows } = await db.query(
    `SELECT l.*, b.name AS business_name, b.paystack_subaccount AS subaccount, b.owner_whatsapp_number AS owner_phone,
            b.payments_paused, b.slug AS shop_slug,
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

export type LinkRow = PaymentLink & { payer_name: string; payer_phone: string; payer_email: string | null };

/** Keeps Paystack's full answer for a payment, once per reference. */
async function logPayment(tx: VerifiedTransaction, link: LinkRow | null, outcome: 'recorded' | 'duplicate' | 'rejected'): Promise<void> {
  await db.query(
    `INSERT INTO payments (reference, paystack_id, link_id, business_id, amount, currency, channel, paid_at, payer_name, payer_phone, payer_email, outcome, raw)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     ON CONFLICT (reference) DO NOTHING`,
    [
      tx.reference, typeof tx.id === 'number' ? tx.id : null, link?.id ?? null, link?.business_id ?? null, tx.amount / 100, tx.currency,
      tx.channel ?? null, tx.paid_at ?? null, link?.payer_name ?? null, link?.payer_phone ?? null, link?.payer_email ?? null, outcome, JSON.stringify(tx),
    ]
  );
}

/**
 * Records what a paid link is for: the sale(s) of a link or shop order (stock
 * goes down), or a repayment of a debt. Used for the first payment, and again
 * when a customer who paid twice chooses to keep it as a second order.
 * Doesn't touch the link's status; the caller does.
 */
export async function recordLinkSale(link: LinkRow, tx: VerifiedTransaction, customerId: number, who: string) {
  const method = channelName(tx.channel);
  const amount = parseFloat(link.amount);
  const trail = `PAYLINK ${link.code} ${tx.reference}`;
  if (link.kind === 'cart') {
    // A storefront order: one sale per item, all for this customer.
    const items = await linkItems(link.id);
    const ids: string[] = [];
    const nos: number[] = [];
    for (const i of items) {
      if (i.productId) await adjustStock(i.productId, -i.quantity);
      const { rows: sale } = await db.query<{ id: string; number: number }>(
        `INSERT INTO sales (business_id, customer_id, product_id, product_name_raw, amount, quantity, payment_method, price_label, raw_message)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id, number`,
        [link.business_id, customerId, i.productId, i.productName, Math.round(i.quantity * i.unitPrice * 100) / 100, i.quantity, method, i.label, trail]
      );
      ids.push(sale[0].id);
      nos.push(sale[0].number);
    }
    let what = items.map(itemText).join(', ');
    const note = [
      `*New order!* ${who} paid you *${formatGHS(amount)}* (${method})`,
      what,
      link.note ? `Deliver to: ${link.note}` : null,
      `+${internationalPhone(link.payer_phone) ?? link.payer_phone}`,
      '',
      `I've saved it as sale${ids.length > 1 ? 's' : ''} ${ids.map((id) => `#${id}`).join(', ')}.`,
    ]
      .filter(Boolean)
      .join('\n');
    if (link.note) what += `, deliver to ${link.note}`;
    return { note, what, saleId: ids[0], saleNo: nos[0] as number | null, creditPaymentId: null as string | null };
  }
  if (link.kind === 'sale') {
    const quantity = parseFloat(link.quantity ?? '1');
    if (link.product_id) await adjustStock(link.product_id, -quantity);
    const { rows: sale } = await db.query<{ id: string; number: number }>(
      `INSERT INTO sales (business_id, customer_id, product_id, product_name_raw, amount, quantity, payment_method, price_label, raw_message)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id, number`,
      [link.business_id, customerId, link.product_id, link.product_name, amount, quantity, method, link.price_label, trail]
    );
    const what = `${quantity !== 1 ? `${quantity} ` : ''}${link.product_name}${link.price_label ? ` (${link.price_label})` : ''}`;
    const note = `✅ *${who} paid you ${formatGHS(amount)}* for ${what} (${method}).\nI've saved it as sale #${sale[0].number}, and their number is in your customers.`;
    return { note, what, saleId: sale[0].id, saleNo: sale[0].number as number | null, creditPaymentId: null as string | null };
  }
  // A debt link: a repayment (a second one simply leaves the customer in credit).
  const { rows: payment } = await db.query<{ id: string }>(
    `INSERT INTO credit_payments (business_id, customer_id, amount, raw_message) VALUES ($1, $2, $3, $4) RETURNING id`,
    [link.business_id, customerId, amount, trail]
  );
  const left = await getBalance(link.business_id, customerId);
  if (left <= 0) await clearPromise(customerId);
  const note = `✅ ${who} paid ${formatGHS(amount)} of what they owe (${method}).\nPayment #${payment[0].id} recorded. ${left > 0 ? `Still owes ${formatGHS(left)}.` : left < 0 ? `They are now GHS ${(-left).toFixed(2)} in credit.` : 'All paid up.'}`;
  return { note, what: 'what they owe', saleId: null as string | null, saleNo: null as number | null, creditPaymentId: payment[0].id };
}

/**
 * Records a payment Paystack has confirmed — exactly once, however many times
 * it's reported (webhook, the customer's return trip and the safety net all
 * call this). Every confirmed payment goes into the payments log with
 * Paystack's full answer. The amount and currency must match the link.
 * A second, different payment for an order already paid opens a refund case.
 * Returns 'recorded', 'already' (handled before, or a double payment now in a
 * refund case) or 'rejected' (not paid, unknown, or the amount doesn't match).
 */
export async function completePayment(tx: VerifiedTransaction): Promise<'recorded' | 'already' | 'rejected'> {
  if (tx.status !== 'success') return 'rejected';

  const result = await withTransaction(async () => {
    // Found by the checkout's own reference, or, for an EARLIER checkout of the
    // same link (the customer went back, changed their details, then approved
    // the first MoMo prompt), by the link code inside the reference.
    // FOR UPDATE: a second report waits here, then finds the payment logged.
    const code = linkCodeFromReference(tx.reference);
    const { rows } = await db.query<LinkRow>(
      'SELECT * FROM payment_links WHERE paystack_reference = $1 OR code = $2 ORDER BY (paystack_reference = $1) DESC LIMIT 1 FOR UPDATE',
      [tx.reference, code]
    );
    const link = rows[0];
    const { rows: seen } = await db.query('SELECT 1 FROM payments WHERE reference = $1', [tx.reference]);
    if (seen.length) return { outcome: 'already' as const };
    if (!link) {
      console.error(`Payment ${tx.reference}: Paystack says it was paid, but it matches no payment link. Check the Paystack dashboard.`);
      await logPayment(tx, null, 'rejected');
      return {
        outcome: 'rejected' as const,
        alert: `⚠️ Payment needs checking
Paystack confirmed ${tx.currency} ${(tx.amount / 100).toFixed(2)} (reference ${tx.reference}), but it matches no payment link, so nothing was recorded. Check it in the Paystack dashboard and refund or record it by hand.`,
      };
    }
    // The customer pays the vendor's price plus the service fee.
    const expected = Math.round((parseFloat(link.amount) + parseFloat(link.fee)) * 100);
    if (tx.currency !== 'GHS' || tx.amount !== expected) {
      console.error(`Payment ${tx.reference}: Paystack reported ${tx.currency} ${tx.amount / 100}, link expects GHS ${expected / 100}`);
      await logPayment(tx, link, 'rejected');
      return {
        outcome: 'rejected' as const,
        alert: `⚠️ Payment needs checking
Link ${link.code}: Paystack confirmed ${tx.currency} ${(tx.amount / 100).toFixed(2)} but the link expects GHS ${(expected / 100).toFixed(2)}, so it wasn't recorded as a sale. Reference ${tx.reference}. Check it in the Paystack dashboard.`,
      };
    }

    const ownerOf = async () =>
      (await db.query<{ phone: string }>('SELECT owner_whatsapp_number AS phone FROM businesses WHERE id = $1', [link.business_id])).rows[0].phone;

    // The seller paying for their own plan: a month from whichever is later,
    // now or the end of what they already have (unused trial days aren't lost).
    // Paying a plan link twice just adds a second month: no refund needed.
    if (link.kind === 'subscription') {
      const twice = link.status === 'paid';
      const period: Period = link.plan_period ?? 'month';
      // A reusable card is kept only if the person paying ticked "save this card" at
      // checkout (they may not be the seller), and it's never charged unless the
      // seller also switches auto-renew on.
      const auth = tx.authorization as { reusable?: boolean; authorization_code?: string; brand?: string; last4?: string } | undefined;
      // Consent is read from this very payment (set at its checkout), not from the link.
      let meta: unknown = tx.metadata;
      if (typeof meta === 'string') {
        try {
          meta = JSON.parse(meta);
        } catch {
          meta = null;
        }
      }
      const consented = (meta as { save_card?: unknown } | null)?.save_card === true;
      const card = consented && tx.channel === 'card' && auth?.reusable && auth.authorization_code ? auth : null;
      const email = (tx.customer as { email?: string } | undefined)?.email ?? null;
      // PERIOD_INTERVAL is a fixed map, so no user input reaches the SQL text.
      const { rows: plan } = await db.query<{ paid_until: Date; autorenew: boolean }>(
        `UPDATE businesses
         SET paid_until = GREATEST(now(), trial_ends_at, COALESCE(paid_until, now())) + interval '${PERIOD_INTERVAL[period]}',
             plan_price = COALESCE(plan_price, $2),
             renew_auth = COALESCE($3, renew_auth), renew_card = COALESCE($4, renew_card),
             renew_email = COALESCE($5, renew_email), renew_period = $6
         WHERE id = $1 RETURNING paid_until, autorenew`,
        [
          link.business_id,
          period === 'month' ? link.amount : (listPrice() ?? link.amount),
          card?.authorization_code ?? null,
          card ? `${(card.brand ?? 'Card').replace(/^./, (c) => c.toUpperCase())} ending ${card.last4 ?? ''}`.trim() : null,
          card ? email : null,
          period,
        ]
      );
      if (!twice) await db.query(`UPDATE payment_links SET status = 'paid', paid_at = now() WHERE id = $1`, [link.id]);
      await logPayment(tx, link, 'recorded');
      const until = formatDate(plan[0].paid_until);
      const offerRenew = card && !plan[0].autorenew;
      return {
        outcome: 'recorded' as const,
        ownerPhone: await ownerOf(),
        note: twice
          ? `✅ Payment received twice for Pro, so I've added another ${PERIOD_NAME[period]}. Pro is paid until ${until}.`
          : `✅ Thank you! Shop Ledger Pro is paid until ${until}.${offerRenew ? `\n\nWant it to renew by itself? I'd charge the same card ${PERIOD_NAME[period] === '1 week' ? 'each week' : `every ${PERIOD_NAME[period]}`} on the day it ends and tell you each time. You can turn it off any time with AUTORENEW OFF.` : ''}`,
        options: offerRenew ? [{ id: 'AUTORENEW ON', title: 'Renew automatically' }] : undefined,
        template: { kind: 'plan' as const, params: [`paid until ${until}`] },
      };
    }

    // Already paid through another checkout: this one is a double payment. A
    // refund case opens; the customer chooses refund or keep on the page they
    // return to. The seller isn't told until it's settled.
    if (link.status === 'paid') {
      await logPayment(tx, link, 'duplicate');
      await openCase(link, tx);
      return { outcome: 'already' as const };
    }

    // An earlier checkout was the one paid: keep its reference on the link.
    if (link.paystack_reference !== tx.reference) {
      await db.query('UPDATE payment_links SET paystack_reference = $2 WHERE id = $1', [link.id, tx.reference]);
    }

    // A debt link already knows its customer; a sale or order saves whoever paid.
    const payer = link.customer_id
      ? { id: link.customer_id, name: link.payer_name }
      : await upsertPayer(link.business_id, link.payer_name, link.payer_phone, link.payer_email);
    // "Ama Mensah (saved as Ama)" when the saved name differs from what they typed.
    const who = payer.name.toLowerCase() === link.payer_name.toLowerCase() ? link.payer_name : `${link.payer_name} (saved as ${payer.name})`;
    // They ticked "send me new stock" and the payment went through: that's their consent.
    if (link.alerts_opt_in && (link.kind === 'sale' || link.kind === 'cart')) {
      await subscribe(link.business_id, internationalPhone(link.payer_phone) ?? link.payer_phone, link.payer_name);
    }
    const rec = await recordLinkSale(link, tx, payer.id, who);
    await db.query(
      `UPDATE payment_links SET status = 'paid', paid_at = now(), sale_id = $2, credit_payment_id = $3 WHERE id = $1`,
      [link.id, rec.saleId, rec.creditPaymentId]
    );
    await logPayment(tx, link, 'recorded');
    // Part of this payment went to Shop Ledger to recover an earlier refund.
    const recovered = await applyRecovery(link.business_id, parseFloat(link.recovery ?? '0'), tx.reference);
    return {
      outcome: 'recorded' as const,
      ownerPhone: await ownerOf(),
      note: recovered ? `${rec.note}
${recovered}` : rec.note,
      receiptFor: rec.saleNo,
      template: { kind: 'payment' as const, params: [link.payer_name, formatGHS(parseFloat(link.amount)), rec.what] },
    };
  });

  // A paid amount we couldn't match: staff look at it (once; a repeat report finds it logged).
  if (result.outcome === 'rejected' && 'alert' in result && result.alert) await notifyStaff(result.alert);

  // Tell the seller after the records are safely saved.
  if (result.outcome === 'recorded') {
    const options =
      'receiptFor' in result && result.receiptFor
        ? [{ id: `RECEIPT ${result.receiptFor}`, title: 'Send receipt' }]
        : 'options' in result
          ? result.options
          : undefined;
    await notifyOwner(result.ownerPhone!, { text: result.note!, options }, result.template!).catch((err) => console.error('Payment notice failed:', err));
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
