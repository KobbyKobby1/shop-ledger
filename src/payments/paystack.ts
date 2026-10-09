import crypto from 'crypto';

// Paystack's API: https://paystack.com/docs/api/
// Amounts go to Paystack in the smallest unit (pesewas: GHS 60 = 6000).
const API = 'https://api.paystack.co';

const secretKey = () => process.env.PAYSTACK_SECRET_KEY ?? '';
export const paystackConfigured = () => secretKey().startsWith('sk_');

async function call<T>(method: 'GET' | 'POST', path: string, body?: object): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${secretKey()}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await res.json().catch(() => ({}))) as { status?: boolean; message?: string; data?: T };
  if (!res.ok || !json.status) throw new Error(`Paystack ${path} failed (${res.status}): ${json.message ?? 'no message'}`);
  return json.data as T;
}

/** Starts a payment; returns the Paystack checkout page to send the customer to. */
export function initializeTransaction(params: {
  email: string;
  amountGhs: number;
  reference: string;
  callbackUrl: string;
  metadata: Record<string, unknown>;
}): Promise<{ authorization_url: string; reference: string }> {
  return call('POST', '/transaction/initialize', {
    email: params.email,
    amount: Math.round(params.amountGhs * 100),
    currency: 'GHS',
    reference: params.reference,
    callback_url: params.callbackUrl,
    metadata: params.metadata,
  });
}

export interface VerifiedTransaction {
  status: string; // 'success' when paid
  reference: string;
  amount: number; // pesewas
  currency: string;
  channel: string; // 'mobile_money', 'card', ...
}

/** Asks Paystack directly what happened to a payment (never trust the redirect alone). */
export function verifyTransaction(reference: string): Promise<VerifiedTransaction> {
  return call('GET', `/transaction/verify/${encodeURIComponent(reference)}`);
}

/**
 * Paystack signs every webhook: x-paystack-signature = HMAC-SHA512 of the raw
 * body, keyed with the secret key. Anything else is someone pretending.
 */
export function isValidPaystackSignature(rawBody: Buffer, header: string | undefined, key = secretKey()): boolean {
  if (!header || !key) return false;
  const expected = Buffer.from(crypto.createHmac('sha512', key).update(rawBody).digest('hex'));
  const given = Buffer.from(header);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

/** "mobile_money" -> "MoMo", "card" -> "Card": how the payment shows in records. */
export const channelName = (channel: string) =>
  ({ mobile_money: 'MoMo', card: 'Card', bank: 'Bank', bank_transfer: 'Bank transfer', ussd: 'USSD' })[channel] ?? channel;
