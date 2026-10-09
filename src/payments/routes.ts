import crypto from 'crypto';
import express, { Request, Response, Router } from 'express';
import { internationalPhone } from '../commands/parser';
import { findLink, startPayment, completePayment, linkUrl } from './links';
import { initializeTransaction, isValidPaystackSignature, paystackConfigured, verifyTransaction } from './paystack';
import { payPage, messagePage } from './pages';

export const paymentsRouter = Router();
paymentsRouter.use(express.urlencoded({ extended: false, limit: '10kb' }));

// Express 4 doesn't catch errors thrown in async handlers; unhandled, one would
// crash the whole server (the WhatsApp bot with it). This turns them into a page.
const safe = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response) => {
  fn(req, res).catch((err) => {
    console.error(`Payment page ${req.method} ${req.path} failed:`, err);
    if (!res.headersSent) res.status(500).send(messagePage('', '⚠️', 'Something went wrong', 'Please try again in a minute.'));
  });
};

const title = (l: NonNullable<Awaited<ReturnType<typeof findLink>>>) =>
  l.kind === 'debt'
    ? `Payment of what you owe`
    : `${l.quantity && parseFloat(l.quantity) !== 1 ? `${parseFloat(l.quantity)} × ` : ''}${l.product_name}${l.price_label ? ` (${l.price_label})` : ''}`;

const notFound = (res: Response) =>
  res.status(404).send(messagePage('', '🔍', 'Link not found', 'This payment link is not valid. Ask the shop to send it again.'));
const alreadyPaid = (res: Response, shop: string) =>
  res.send(messagePage(shop, '✅', 'Already paid', 'This has been paid. Thank you!'));

/** The payment page the customer opens. */
paymentsRouter.get('/p/:code', safe(async (req, res) => {
  const link = await findLink(req.params.code);
  if (!link) return notFound(res);
  if (link.status === 'paid') return alreadyPaid(res, link.business_name);
  res.send(
    payPage({
      code: link.code,
      shop: link.business_name,
      title: title(link),
      amount: parseFloat(link.amount),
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
  if (link.status === 'paid') return alreadyPaid(res, link.business_name);

  const name = String(req.body?.name ?? '').trim().slice(0, 80);
  const phoneTyped = String(req.body?.phone ?? '').trim().slice(0, 20);
  const emailTyped = String(req.body?.email ?? '').trim().slice(0, 120);
  const phone = internationalPhone(phoneTyped);
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTyped) ? emailTyped : null;
  const again = (error: string) =>
    res.status(400).send(
      payPage({ code: link.code, shop: link.business_name, title: title(link), amount: parseFloat(link.amount), name, phone: phoneTyped, email: emailTyped, error })
    );
  if (!name) return again('Please enter your name.');
  if (!phone) return again('Please enter a valid phone number, e.g. 055 123 4567.');
  if (emailTyped && !email) return again('That email address doesn’t look right. You can leave it empty.');
  if (!paystackConfigured()) return again('Payments are not set up yet. Please pay the shop directly.');

  // Each attempt gets its own reference; only a confirmed one gets recorded.
  const reference = `SL-${link.code}-${crypto.randomBytes(4).toString('hex')}`;
  try {
    await startPayment(link.code, { name, phone, email }, reference);
    const checkout = await initializeTransaction({
      // Paystack requires an email; customers without one get a placeholder tied to their number.
      email: email ?? `${phone}@customers.shopledger.app`,
      amountGhs: parseFloat(link.amount),
      reference,
      callbackUrl: `${linkUrl(link.code)}/done`,
      metadata: { link: link.code, shop: link.business_name },
    });
    res.redirect(303, checkout.authorization_url);
  } catch (err) {
    console.error('Starting payment failed:', err);
    again('We couldn’t start the payment. Please try again in a minute.');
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
  if (now?.status === 'paid') {
    return res.send(messagePage(link.business_name, '✅', 'Payment received', `Thank you! ${link.business_name} has been notified.`));
  }
  res.send(
    messagePage(link.business_name, '⏳', 'Payment not confirmed yet', 'If you completed the payment, it will be confirmed shortly. Otherwise, go back to the link and try again.')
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
