import crypto from 'crypto';

// Paystack's API: https://paystack.com/docs/api/
// Amounts go to Paystack in the smallest unit (pesewas: GHS 60 = 6000).
const API = 'https://api.paystack.co';

const secretKey = () => process.env.PAYSTACK_SECRET_KEY ?? '';
export const paystackConfigured = () => secretKey().startsWith('sk_');

// Give up on Paystack after this long rather than keeping a customer (or a
// seller's PAYOUT, which runs inside a database transaction) waiting.
const TIMEOUT_MS = 15_000;

async function call<T>(method: 'GET' | 'POST' | 'PUT', path: string, body?: object): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${secretKey()}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const json = (await res.json().catch(() => ({}))) as { status?: boolean; message?: string; data?: T };
  if (!res.ok || !json.status) throw new Error(`Paystack ${path} failed (${res.status}): ${json.message ?? 'no message'}`);
  return json.data as T;
}

/**
 * Starts a payment; returns the Paystack checkout page to send the customer to.
 * Split payment: the customer pays `totalGhs`; `feeGhs` of it goes to the
 * platform's own account and the rest straight to the vendor's subaccount.
 * Paystack's processing charge comes out of the platform's share ("account"
 * bears it), so the vendor receives their full price. Without a subaccount
 * (a seller paying for their plan) it all goes to the platform.
 */
export function initializeTransaction(params: {
  email: string;
  totalGhs: number;
  feeGhs: number;
  subaccount: string | null;
  reference: string;
  callbackUrl: string;
  metadata: Record<string, unknown>;
}): Promise<{ authorization_url: string; reference: string }> {
  return call('POST', '/transaction/initialize', {
    email: params.email,
    amount: Math.round(params.totalGhs * 100),
    currency: 'GHS',
    reference: params.reference,
    callback_url: params.callbackUrl,
    metadata: params.metadata,
    ...(params.subaccount
      ? { subaccount: params.subaccount, transaction_charge: Math.round(params.feeGhs * 100), bearer: 'account' }
      : {}),
  });
}

export interface SettlementOption {
  name: string;
  code: string;
  type: string; // 'mobile_money' or 'ghipss' (bank)
}

let settlementCache: SettlementOption[] | null = null;
/** Where Ghanaian vendors can be paid: the MoMo networks and banks Paystack settles to. */
export async function settlementOptions(): Promise<SettlementOption[]> {
  if (!settlementCache) {
    const data = await call<{ name: string; code: string; type: string }[]>('GET', '/bank?currency=GHS');
    settlementCache = data.map((b) => ({ name: b.name, code: b.code, type: b.type }));
  }
  return settlementCache;
}

/** Whose account a number is, according to the bank or MoMo network. */
export async function resolveAccount(accountNumber: string, bankCode: string): Promise<string> {
  const data = await call<{ account_name: string }>(
    'GET',
    `/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`
  );
  return data.account_name;
}

/** Creates (or, with `existing`, repoints) the vendor's subaccount; returns its code. */
export async function saveSubaccount(
  params: { businessName: string; bankCode: string; accountNumber: string; phone: string },
  existing?: string | null
): Promise<string> {
  const body = {
    business_name: params.businessName,
    settlement_bank: params.bankCode,
    account_number: params.accountNumber,
    percentage_charge: 0, // the platform fee is set per payment (transaction_charge)
    primary_contact_phone: params.phone,
    description: 'Shop Ledger vendor',
  };
  const data = existing
    ? await call<{ subaccount_code: string }>('PUT', `/subaccount/${encodeURIComponent(existing)}`, body)
    : await call<{ subaccount_code: string }>('POST', '/subaccount', body);
  return data.subaccount_code ?? existing!;
}

/**
 * The platform's service fee on a payment link, paid by the customer on top of
 * the vendor's price. PLATFORM_FEE_PERCENT (default 3, which covers Paystack's
 * charge with a margin) with a floor of PLATFORM_FEE_MIN (default GHS 0.50).
 */
/**
 * The most one online payment may be for (MAX_ONLINE_ORDER_GHS, default
 * GHS 20,000). Bigger orders are better paid directly: MoMo wallets have daily
 * limits, and a mistyped quantity shouldn't reach a checkout.
 */
export const maxOnlineOrder = () => {
  const n = parseFloat(process.env.MAX_ONLINE_ORDER_GHS ?? '');
  return Number.isFinite(n) && n > 0 ? n : 20_000;
};

export function serviceFee(amountGhs: number): number {
  const pct = parseFloat(process.env.PLATFORM_FEE_PERCENT ?? '3');
  const min = parseFloat(process.env.PLATFORM_FEE_MIN ?? '0.5');
  return Math.round(Math.max((amountGhs * pct) / 100, min) * 100) / 100;
}

/**
 * Charges a card the customer saved with us before (auto-renew of the seller's
 * own Pro plan). Paystack reports the outcome; the caller verifies it like any
 * payment, so it's recorded exactly once.
 */
export function chargeAuthorization(params: { email: string; amountGhs: number; authorizationCode: string; reference: string }) {
  return call<{ status: string; reference: string }>('POST', '/transaction/charge_authorization', {
    email: params.email,
    amount: Math.round(params.amountGhs * 100),
    authorization_code: params.authorizationCode,
    reference: params.reference,
    currency: 'GHS',
  });
}

export interface VerifiedTransaction {
  status: string; // 'success' when paid
  reference: string;
  amount: number; // pesewas
  currency: string;
  channel: string; // 'mobile_money', 'card', ...
  // Paystack sends much more (customer, authorization, fees, split...); all of
  // it is kept as-is in the payments log.
  id?: number;
  paid_at?: string;
  [more: string]: unknown;
}

/**
 * Refunds a payment (all of it, or `amountGhs` of it) back to the customer's
 * card or MoMo. Used for our own service fee on a double payment: that part
 * is the platform's money. Whose balance a refund of a split payment comes
 * from isn't documented, so full refunds stay a staff decision.
 */
export function refundTransaction(reference: string, amountGhs?: number): Promise<{ status: string }> {
  return call('POST', '/refund', { transaction: reference, ...(amountGhs ? { amount: Math.round(amountGhs * 100) } : {}) });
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
