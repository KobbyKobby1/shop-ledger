import crypto from 'crypto';
import express, { Request, Response, Router } from 'express';
import { internationalPhone } from '../commands/parser';
import { findLink, startPayment, completePayment, linkUrl } from './links';
import { initializeTransaction, isValidPaystackSignature, paystackConfigured, verifyTransaction } from './paystack';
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
function billFor(link: Link): Bill {
  const amount = parseFloat(link.amount);
  const fee = parseFloat(link.fee);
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

const notFound = (res: Response) =>
  res.status(404).send(messagePage('This link doesn’t work', 'Ask the shop to send you a new payment link.'));
const receipt = (res: Response, link: Link) =>
  res.send(receiptPage({ bill: billFor(link), payer: link.payer_name, paidAt: link.paid_at, reference: link.code }));

/** The payment page the customer opens (or their receipt, once paid). */
paymentsRouter.get('/p/:code', safe(async (req, res) => {
  const link = await findLink(req.params.code);
  if (!link) return notFound(res);
  if (link.status === 'paid') return receipt(res, link);
  res.send(
    payPage({
      code: link.code,
      bill: billFor(link),
      // A debt link already knows who it's for.
      name: link.customer_name ?? undefined,
      phone: link.customer_phone ? `+${link.customer_phone}` : undefined,
    })
  );
}));

/** The form: check the details, then send the customer to Paystack's checkout. */
paymentsRouter.post('/p/:code', safe(async (req, res) => {
  const link = await findLink(req.params.code);
  if (!link) return notFound(res);
  if (link.status === 'paid') return receipt(res, link);

  const name = String(req.body?.name ?? '').trim().slice(0, 80);
  const phoneTyped = String(req.body?.phone ?? '').trim().slice(0, 20);
  const emailTyped = String(req.body?.email ?? '').trim().slice(0, 120);
  const phone = internationalPhone(phoneTyped);
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTyped) ? emailTyped : null;
  const again = (error: string) =>
    res.status(400).send(payPage({ code: link.code, bill: billFor(link), name, phone: phoneTyped, email: emailTyped, error }));
  if (!name) return again('Enter your name.');
  if (!phone) return again('Enter a phone number like 055 123 4567.');
  if (emailTyped && !email) return again('That email address isn’t complete. Fix it or leave it empty.');
  if (!paystackConfigured() || !link.subaccount) {
    return again(`${link.business_name} hasn’t finished setting up payments yet. Pay them directly for now.`);
  }

  // Each attempt gets its own reference; only a confirmed one gets recorded.
  const reference = `SL-${link.code}-${crypto.randomBytes(4).toString('hex')}`;
  try {
    await startPayment(link.code, { name, phone, email }, reference);
    const checkout = await initializeTransaction({
      // Paystack requires an email; customers without one get a placeholder tied to their number.
      email: email ?? `${phone}@customers.shopledger.app`,
      totalGhs: parseFloat(link.amount) + parseFloat(link.fee),
      feeGhs: parseFloat(link.fee),
      subaccount: link.subaccount,
      reference,
      callbackUrl: `${linkUrl(link.code)}/done`,
      metadata: { link: link.code, shop: link.business_name },
    });
    res.redirect(303, checkout.authorization_url);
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
  if (link.status !== 'paid' && reference && reference === link.paystack_reference) {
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
