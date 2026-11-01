import crypto from 'crypto';
import express, { Request, Response, Router } from 'express';
import { internationalPhone } from '../commands/parser';
import { db } from '../db/pool';
import { findLink, startPayment, completePayment, linkUrl, linkItems, itemText, linkCodeFromReference, CartItem } from './links';
import { initializeTransaction, isValidPaystackSignature, paystackConfigured, serviceFee, verifyTransaction } from './paystack';
import { Bill, payPage, receiptPage, messagePage } from './pages';

export const paymentsRouter = Router();
paymentsRouter.use(express.urlencoded({ extended: false, limit: '10kb' }));

// Express 4 doesn't catch errors thrown in async handlers; unhandled, one would
// crash the whole server (the WhatsApp bot with it). This turns them into a page.
const safe = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response) => {
  fn(req, res).catch((err) => {
    console.error(`Payment page ${req.method} ${req.path} failed:`, err);
    if (!res.headersSent) res.status(500).send(messagePage('Something went wrong', 'Please try again in a minute.'));
  });
};

type Link = NonNullable<Awaited<ReturnType<typeof findLink>>>;
const money = (n: number) => `GHS ${n.toFixed(2)}`;

/** The link as the slip shows it: item line(s), what goes to the shop, the fee. */
async function billFor(link: Link): Promise<Bill> {
  const amount = parseFloat(link.amount);
  const fee = parseFloat(link.fee);
  if (link.kind === 'subscription') {
    return { shop: 'Shop Ledger', lines: [{ what: `${link.business_name}: Shop Ledger plan, 1 month`, amount }], subtotal: amount, fee, heading: 'Your plan' };
  }
  if (link.kind === 'cart') {
    return { ...cartBill(link.business_name, await linkItems(link.id), link.note), subtotal: amount, fee };
  }
  if (link.kind === 'debt') {
    return { shop: link.business_name, lines: [{ what: `What you owe ${link.business_name}`, amount }], subtotal: amount, fee };
  }
  const qty = link.quantity ? parseFloat(link.quantity) : 1;
  const name = `${link.product_name}${link.price_label ? ` (${link.price_label})` : ''}`;
  return {
    shop: link.business_name,
    lines: [{ what: qty !== 1 ? `${qty} × ${name}` : name, each: qty !== 1 ? `${money(amount / qty)} each` : undefined, amount }],
    subtotal: amount,
    fee,
  };
}

/** A shop-page order as the slip shows it, priced from its items. */
export function cartBill(shop: string, items: CartItem[], note: string | null): Bill {
  const lines = items.map((i) => ({
    what: itemText(i),
    each: i.quantity !== 1 ? `${money(i.unitPrice)} each` : undefined,
    amount: Math.round(i.quantity * i.unitPrice * 100) / 100,
  }));
  const subtotal = Math.round(lines.reduce((s, l) => s + l.amount, 0) * 100) / 100;
  return { shop, lines, subtotal, fee: serviceFee(subtotal), note: note ?? undefined, heading: 'Your order' };
}

/** The details typed on a payment form, checked. `error` says what to fix. */
export function readPayer(body: Record<string, unknown> | undefined) {
  const name = String(body?.name ?? '').trim().slice(0, 80);
  const phoneTyped = String(body?.phone ?? '').trim().slice(0, 20);
  const emailTyped = String(body?.email ?? '').trim().slice(0, 120);
  const phone = internationalPhone(phoneTyped);
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTyped) ? emailTyped : null;
  const error = !name
    ? 'Enter your name.'
    : !phone
      ? 'Enter a phone number like 055 123 4567.'
      : emailTyped && !email
        ? 'That email address isn’t complete. Fix it or leave it empty.'
        : null;
  return { name, phoneTyped, emailTyped, phone, email, error };
}

/** How long tapping Pay again reuses the checkout already opened. */
const REUSE_MINUTES = 10;

/**
 * The Paystack checkout address for this link and payer. Tapping Pay again
 * within REUSE_MINUTES with the same details goes back to the checkout
 * already open, so repeated taps don't each start a new Paystack
 * transaction. Nothing is recorded here: a sale is recorded only when
 * Paystack confirms the payment (completePayment).
 */
export async function beginCheckout(
  link: Link,
  payer: { name: string; phone: string; email: string | null }
): Promise<string> {
  const recent = link.checkout_url && link.checkout_at && Date.now() - new Date(link.checkout_at).getTime() < REUSE_MINUTES * 60_000;
  const samePayer = link.payer_name === payer.name && link.payer_phone === payer.phone && (link.payer_email ?? null) === payer.email;
  if (recent && samePayer) return link.checkout_url!;

  // Each new attempt gets its own reference; only a confirmed one gets recorded.
  const reference = `SL-${link.code}-${crypto.randomBytes(4).toString('hex')}`;
  await startPayment(link.code, payer, reference);
  const checkout = await initializeTransaction({
    // Paystack requires an email; customers without one get a placeholder tied to their number.
    email: payer.email ?? `${payer.phone}@customers.shopledger.app`,
    totalGhs: parseFloat(link.amount) + parseFloat(link.fee),
    feeGhs: parseFloat(link.fee),
    subaccount: link.kind === 'subscription' ? null : link.subaccount,
    reference,
    callbackUrl: `${linkUrl(link.code)}/done`,
    metadata: { link: link.code, shop: link.business_name },
  });
  await db.query('UPDATE payment_links SET checkout_url = $2, checkout_at = now() WHERE code = $1', [link.code, checkout.authorization_url]);
  return checkout.authorization_url;
}

const notFound = (res: Response) =>
  res.status(404).send(messagePage('This link doesn’t work', 'Ask the shop to send you a new payment link.'));
const receipt = async (res: Response, link: Link) =>
  res.send(receiptPage({ bill: await billFor(link), payer: link.payer_name, paidAt: link.paid_at, reference: link.code }));

/** The payment page the customer opens (or their receipt, once paid). */
paymentsRouter.get('/p/:code', safe(async (req, res) => {
  const link = await findLink(req.params.code);
  if (!link) return notFound(res);
  if (link.status === 'paid') return receipt(res, link);
  // A debt link already knows who it's for; a storefront order, who ordered; a plan, the seller.
  const subscription = link.kind === 'subscription';
  const name = subscription ? link.business_name : (link.customer_name ?? link.payer_name ?? undefined);
  const phone = subscription ? link.owner_phone : (link.customer_phone ?? (link.kind === 'cart' ? link.payer_phone : null));
  res.send(payPage({ action: `/p/${link.code}`, bill: await billFor(link), name, phone: phone ? `+${phone}` : undefined, email: link.payer_email ?? undefined }));
}));

/** The form: check the details, then send the customer to Paystack's checkout. */
paymentsRouter.post('/p/:code', safe(async (req, res) => {
  const link = await findLink(req.params.code);
  if (!link) return notFound(res);
  if (link.status === 'paid') return receipt(res, link);

  const payer = readPayer(req.body);
  const bill = await billFor(link);
  const again = (error: string) =>
    res.status(400).send(payPage({ action: `/p/${link.code}`, bill, name: payer.name, phone: payer.phoneTyped, email: payer.emailTyped, error }));
  if (payer.error) return again(payer.error);
  // Vendors' money goes straight to their own account, so they must have set one.
  if (!paystackConfigured() || (link.kind !== 'subscription' && !link.subaccount)) {
    return again(`${link.business_name} hasn’t finished setting up payments yet. Pay them directly for now.`);
  }

  try {
    res.redirect(303, await beginCheckout(link, { name: payer.name, phone: payer.phone!, email: payer.email }));
  } catch (err) {
    console.error('Starting payment failed:', err);
    again('Paystack didn’t respond. Try again in a minute.');
  }
}));

/** Where Paystack sends the customer back. Ask Paystack directly; never trust the redirect alone. */
paymentsRouter.get('/p/:code/done', safe(async (req, res) => {
  const link = await findLink(req.params.code);
  if (!link) return notFound(res);
  const reference = String(req.query.reference ?? req.query.trxref ?? '');
  // Any checkout of THIS link: the customer may return from an earlier one.
  if (link.status !== 'paid' && reference && linkCodeFromReference(reference) === link.code) {
    try {
      await completePayment(await verifyTransaction(reference));
    } catch (err) {
      console.error('Verifying payment failed:', err);
    }
  }
  const now = await findLink(req.params.code);
  if (now?.status === 'paid') return receipt(res, now);
  res.send(
    messagePage(
      'Payment not confirmed yet',
      'If you finished paying, this page will show your receipt in a minute. Refresh it, or open the link again. If you didn’t finish, open the link and pay again.'
    )
  );
}));

/** Paystack's webhook: the authoritative "this was paid". Signed with our secret key. */
paymentsRouter.post('/paystack/webhook', safe(async (req, res) => {
  const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
  if (!rawBody || !isValidPaystackSignature(rawBody, req.get('x-paystack-signature'))) {
    res.sendStatus(401);
    return;
  }
  res.sendStatus(200); // answer fast; Paystack retries slow webhooks
  const event = req.body as { event?: string; data?: { reference?: string } };
  if (event.event !== 'charge.success' || !event.data?.reference) return;
  try {
    // Re-check with Paystack rather than trusting the webhook body's figures.
    await completePayment(await verifyTransaction(event.data.reference));
  } catch (err) {
    console.error('Paystack webhook handling failed:', err);
  }
}));
