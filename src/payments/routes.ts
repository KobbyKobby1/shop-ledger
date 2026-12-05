import crypto from 'crypto';
import express, { Request, Response, Router } from 'express';
import { internationalPhone } from '../commands/parser';
import { db } from '../db/pool';
import { findLink, startPayment, completePayment, linkUrl, linkItems, itemText, linkCodeFromReference, CartItem } from './links';
import { initializeTransaction, isValidPaystackSignature, paystackConfigured, serviceFee, verifyTransaction } from './paystack';
import { Bill, payPage, receiptPage, messagePage, helpPage, caseCustomerPage, orderHelpPage } from './pages';
import { caseByCode, customerCanAct, failedProofs, keepAsSecondOrder, logEvent, lookupForCustomer, privateCaseUrl, recoveryForCheckout, refundCase, RefundCase } from './cases';
import { sendWhatsAppMessage } from '../whatsapp/client';
import { publicUrl } from './pages';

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

/** Sales and shop orders offer the shop's new-stock alerts; debts and plans don't. */
export const offersAlerts = (link: { kind: string }) => link.kind === 'sale' || link.kind === 'cart';
/** The new-stock tick on a payment form. */
export const readAlerts = (body: Record<string, unknown> | undefined) => body?.alerts === 'on';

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
  payer: { name: string; phone: string; email: string | null },
  /** Paying for Pro: did this payer tick "save my card for auto-renew"? */
  saveCard = false,
  /** A sale or order: did they tick "send me new stock"? Counts once the payment goes through. */
  alerts = false
): Promise<string> {
  await db.query('UPDATE payment_links SET alerts_opt_in = $2 WHERE code = $1', [link.code, alerts && offersAlerts(link)]);
  const recent = link.checkout_url && link.checkout_at && Date.now() - new Date(link.checkout_at).getTime() < REUSE_MINUTES * 60_000;
  const samePayer = link.payer_name === payer.name && link.payer_phone === payer.phone && (link.payer_email ?? null) === payer.email;
  // A checkout carries its payer's card choice, so a different choice needs a new one.
  if (recent && samePayer && link.save_card === saveCard) return link.checkout_url!;

  // Each new attempt gets its own reference; only a confirmed one gets recorded.
  // 128 random bits: a reference can prove who paid (refund cases), so it must not be guessable.
  const reference = `SL-${link.code}-${crypto.randomBytes(16).toString('hex')}`;
  await startPayment(link.code, payer, reference);
  // Recovering a refund Shop Ledger paid for this seller: our share of this
  // payment is larger by that much. The customer pays exactly the same.
  const recovery = link.kind === 'subscription' ? 0 : await recoveryForCheckout(link.business_id, link.id, parseFloat(link.amount));
  await db.query('UPDATE payment_links SET recovery = $2 WHERE code = $1', [link.code, recovery]);
  const checkout = await initializeTransaction({
    // Paystack requires an email; customers without one get a placeholder tied to their number.
    email: payer.email ?? `${payer.phone}@customers.shopledger.app`,
    totalGhs: parseFloat(link.amount) + parseFloat(link.fee),
    feeGhs: parseFloat(link.fee) + recovery,
    subaccount: link.kind === 'subscription' ? null : link.subaccount,
    reference,
    callbackUrl: `${linkUrl(link.code)}/done`,
    // The card choice travels with this payment, so it's this payer's consent
    // that decides (completePayment reads it back from Paystack).
    metadata: { link: link.code, shop: link.business_name, ...(link.kind === 'subscription' ? { save_card: saveCard } : {}) },
  });
  await db.query('UPDATE payment_links SET checkout_url = $2, checkout_at = now(), save_card = $3 WHERE code = $1', [
    link.code,
    checkout.authorization_url,
    link.kind === 'subscription' && saveCard,
  ]);
  return checkout.authorization_url;
}

const notFound = (res: Response) =>
  res.status(404).send(messagePage('This link doesn’t work', 'Ask the shop to send you a new payment link.'));
const receipt = async (res: Response, link: Link) =>
  res.send(
    receiptPage({
      bill: await billFor(link),
      payer: link.payer_name,
      paidAt: link.paid_at,
      reference: link.code,
      // A shop-page order: a way to buy again (a new order, not this one).
      orderAgain: link.kind === 'cart' && link.shop_slug ? `${publicUrl()}/s/${link.shop_slug}` : undefined,
    })
  );

/** The customer's view of a case (phone already checked by the caller). */
const showCase = (
  res: Response,
  c: RefundCase & { shop: string },
  phone: string,
  extra: { message?: string; justPaid?: boolean; token?: string; privateUrl?: string } = {}
) =>
  res.send(
    caseCustomerPage({
      code: c.code, shop: c.shop, status: c.status, total: parseFloat(c.total), channel: c.channel,
      refundDueAt: c.refund_due_at, refundedAt: c.refunded_at, resolvedAt: c.resolved_at, phone, ...extra,
    })
  );
/** The payment page the customer opens (or their receipt, once paid). */
paymentsRouter.get('/p/:code', safe(async (req, res) => {
  const link = await findLink(req.params.code);
  if (!link) return notFound(res);
  if (link.status === 'paid') return receipt(res, link);
  // A debt link already knows who it's for; a storefront order, who ordered; a plan, the seller.
  const subscription = link.kind === 'subscription';
  const name = subscription ? link.business_name : (link.customer_name ?? link.payer_name ?? undefined);
  const phone = subscription ? link.owner_phone : (link.customer_phone ?? (link.kind === 'cart' ? link.payer_phone : null));
  res.send(payPage({ action: `/p/${link.code}`, bill: await billFor(link), name, phone: phone ? `+${phone}` : undefined, email: link.payer_email ?? undefined, saveCard: subscription ? { checked: false } : undefined, alerts: offersAlerts(link) ? { checked: false } : undefined }));
}));

/** The form: check the details, then send the customer to Paystack's checkout. */
paymentsRouter.post('/p/:code', safe(async (req, res) => {
  const link = await findLink(req.params.code);
  if (!link) return notFound(res);
  if (link.status === 'paid') return receipt(res, link);

  const payer = readPayer(req.body);
  const bill = await billFor(link);
  const saveCard = link.kind === 'subscription' && req.body?.save_card === 'on';
  const alerts = offersAlerts(link) && readAlerts(req.body);
  const again = (error: string) =>
    res.status(400).send(payPage({ action: `/p/${link.code}`, bill, name: payer.name, phone: payer.phoneTyped, email: payer.emailTyped, error, saveCard: link.kind === 'subscription' ? { checked: saveCard } : undefined, alerts: offersAlerts(link) ? { checked: alerts } : undefined }));
  if (payer.error) return again(payer.error);
  // Vendors' money goes straight to their own account, so they must have set one.
  if (!paystackConfigured() || (link.kind !== 'subscription' && !link.subaccount)) {
    return again(`${link.business_name} hasn’t finished setting up payments yet. Pay them directly for now.`);
  }
  if (link.kind !== 'subscription' && link.payments_paused) {
    return again(`${link.business_name} isn’t taking online payments right now. Please pay them directly.`);
  }

  try {
    res.redirect(303, await beginCheckout(link, { name: payer.name, phone: payer.phone!, email: payer.email }, saveCard, alerts));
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
  // Any checkout of THIS link: the customer may return from an earlier one, or
  // from a second checkout of an order already paid (a double payment).
  if (reference && linkCodeFromReference(reference) === link.code && (link.status !== 'paid' || reference !== link.paystack_reference)) {
    try {
      await completePayment(await verifyTransaction(reference));
    } catch (err) {
      console.error('Verifying payment failed:', err);
    }
  }
  // That payment was a second one for this order: show its case straight away.
  if (reference) {
    const { rows } = await db.query<{ code: string }>('SELECT code FROM refund_cases WHERE payment_reference = $1', [reference]);
    const c = rows[0] ? await caseByCode(rows[0].code) : null;
    // Only the customer reaches this page from Paystack, so they get the case's private link.
    if (c) return showCase(res, c, c.customer_phone ?? '', { justPaid: true, token: c.customer_token ?? undefined, privateUrl: privateCaseUrl(c) });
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

/**
 * /help: a customer finds their payment or refund case with a case or receipt
 * number and the phone they paid with. Nothing is shown unless both match.
 */
paymentsRouter.get('/help', (req, res) => res.send(helpPage({ q: String(req.query.q ?? '').slice(0, 40) })));

paymentsRouter.post('/help', safe(async (req, res) => {
  const q = String(req.body?.q ?? '').trim().slice(0, 40);
  const phoneTyped = String(req.body?.phone ?? '').trim().slice(0, 20);
  const found = await lookupForCustomer(q, phoneTyped);
  if ('error' in found) return res.status(400).send(helpPage({ q, phone: phoneTyped, error: found.error }));
  const phone = internationalPhone(phoneTyped)!;
  if ('case' in found) return showCase(res, found.case, phone);
  const o = found.order;
  res.send(orderHelpPage({
    code: o.code, shop: o.shop, total: parseFloat(o.amount) + parseFloat(o.fee), paidAt: o.paid_at,
    reference: o.paystack_reference, phone, paid: o.status === 'paid',
  }));
}));

/** The customer's private case link: manage the case without a phone number. */
paymentsRouter.get('/help/case/:code', safe(async (req, res) => {
  const c = await caseByCode(req.params.code);
  const token = String(req.query.t ?? '');
  if (!c || !customerCanAct(c, token)) return res.status(404).send(helpPage({ error: 'That case link doesn’t work. Look up your case with its number and your phone number.' }));
  showCase(res, c, c.customer_phone ?? '', { token });
}));

/**
 * The customer's choices on a case. Seeing a case needs its number and the
 * customer's phone. "Refund now" needs nothing more: a refund can only return
 * the money to the card or MoMo account it came from. "Keep it as a second
 * order" means no refund, so it also needs proof only the customer has: the
 * private token or the second payment's reference (customerCanAct). Every
 * wrong token or reference counts towards a lockout; each action records
 * where it came from.
 */
paymentsRouter.post('/help/case', safe(async (req, res) => {
  const c = await caseByCode(String(req.body?.case ?? ''));
  const token = String(req.body?.t ?? '') || undefined;
  const ref = String(req.body?.ref ?? '').slice(0, 80) || undefined;
  const proven = Boolean(c && customerCanAct(c, token, ref, await failedProofs(c.id)));
  // The private token is only handed back when it was the token that proved it, never a reference.
  const tokenOk = Boolean(c && token && customerCanAct(c, token));
  const phoneOk = Boolean(c && c.customer_phone && internationalPhone(String(req.body?.phone ?? '')) === c.customer_phone);
  if (!c || (!proven && !phoneOk)) return res.status(400).send(helpPage({ error: 'Please look up your case again.' }));
  const phone = c.customer_phone ?? '';
  const action = String(req.body?.action ?? '');
  const from = `from ${req.ip ?? 'unknown address'}, ${String(req.get('user-agent') ?? 'unknown browser').slice(0, 120)}`;
  // Every wrong token or reference counts towards the limit, whatever the action.
  if ((token || ref) && !proven) {
    await logEvent(c.id, 'customer', `Refused: wrong private link or payment reference for "${action || 'view'}" (${from}).`);
    if (action === 'keep') {
      return showCase(res, c, phone, { message: 'That reference doesn’t match your second payment. Check your Paystack receipt, or use the private link from the page you saw after paying.' });
    }
  }
  let message: string | undefined;
  if (action === 'keep') {
    if (!proven) return showCase(res, c, phone, { message: 'To keep it, enter the reference of your second payment (on your Paystack receipt).' });
    await logEvent(c.id, 'customer', `Asked to keep the second payment as a second order (${from}).`);
    const r = await keepAsSecondOrder(c.code);
    message = r.message;
    if (r.ok && r.ownerPhone && r.note) await sendWhatsAppMessage(r.ownerPhone, r.note).catch((err) => console.error('Keep notice failed:', err));
  } else if (action === 'refund') {
    await logEvent(c.id, 'customer', `Asked for the refund now (${from}).`);
    message = (await refundCase(c, 'customer')).message;
  }
  showCase(res, (await caseByCode(c.code))!, phone, { message, token: tokenOk ? token : undefined });
}));

/**
 * A double payment we didn't see (e.g. its confirmation never reached us): the
 * customer gives the second payment's reference, and we ask Paystack directly.
 * A real second payment opens a case like any other; anything else is refused.
 */
paymentsRouter.post('/help/claim', safe(async (req, res) => {
  const code = String(req.body?.code ?? '');
  const phoneTyped = String(req.body?.phone ?? '');
  const ref = String(req.body?.ref ?? '').trim().slice(0, 40);
  const found = await lookupForCustomer(code, phoneTyped);
  if ('error' in found) return res.status(400).send(helpPage({ error: found.error }));
  if ('case' in found) return showCase(res, found.case, internationalPhone(phoneTyped)!);
  const o = found.order;
  const again = (error: string) =>
    res.status(400).send(orderHelpPage({
      code: o.code, shop: o.shop, total: parseFloat(o.amount) + parseFloat(o.fee), paidAt: o.paid_at,
      reference: o.paystack_reference, phone: internationalPhone(phoneTyped)!, paid: o.status === 'paid', error,
    }));
  if (linkCodeFromReference(ref) !== o.code) return again('That reference isn’t for this order. Check your payment message.');
  if (ref === o.paystack_reference) return again('That’s the payment we already have for this order.');
  try {
    await completePayment(await verifyTransaction(ref));
  } catch {
    return again('Paystack has no completed payment with that reference. If money left your account, send us the details through SUPPORT on WhatsApp.');
  }
  const { rows } = await db.query<{ code: string }>('SELECT code FROM refund_cases WHERE payment_reference = $1', [ref]);
  if (!rows[0]) return again('Paystack doesn’t show that payment as completed, so nothing was charged.');
  // They proved it with the second payment's reference, so they get the private link.
  const c = (await caseByCode(rows[0].code))!;
  showCase(res, c, internationalPhone(phoneTyped)!, {
    message: 'We found your second payment and opened a refund case.',
    token: c.customer_token ?? undefined,
    privateUrl: privateCaseUrl(c),
  });
}));
