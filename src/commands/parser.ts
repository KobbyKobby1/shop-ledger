/**
 * Splits the first "word" off a message to get the command keyword, e.g.
 *   "SALE 150 | Fried Rice | Ama | MoMo"  ->  { command: "SALE", rest: "150 | Fried Rice | Ama | MoMo" }
 */
export function splitCommand(text: string): { command: string; rest: string } {
  // The keyword ends at a space or a field separator, so "DELIVERY, Kwame"
  // and "SALE|150" work too.
  const m = text.trim().match(/^([^\s|,]*)[\s|,]*([\s\S]*)$/)!;
  return { command: m[1].toUpperCase(), rest: m[2].trim() };
}

// Field separators: "|", a new line, or a comma — except a comma between two
// digits, which is a thousands separator ("1,450").
const SEPARATOR = /\||\n|(?<!\d),|,(?!\d)/;

/**
 * Splits the remainder of a command into fields, trimming each one. "|" is hard
 * to find on phone keyboards, so commas and new lines work too. Blank fields
 * stay in position as undefined so later fields don't shift, and one leading
 * separator (as in "DELIVERY | Kwame | ...") is ignored. e.g.
 *   "150 | Fried Rice | Ama | MoMo"  ->  ["150", "Fried Rice", "Ama", "MoMo"]
 *   "1,450, Fried Rice, , MoMo"      ->  ["1,450", "Fried Rice", undefined, "MoMo"]
 */
export function splitPipeArgs(rest: string): (string | undefined)[] {
  if (!rest) return [];
  return rest
    .replace(/^\s*[|,\n]/, '')
    .split(SEPARATOR)
    .map((part) => part.trim() || undefined);
}

// An amount as people type it: optional GHS / GH₵ / GH¢ / ₵ / ¢ prefix, digits
// with optional thousands commas, up to 2 decimals, optional "cedis" suffix.
const AMOUNT = String.raw`(?:gh[s₵¢c]|[₵¢])?\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?\s*(?:ghs|cedis?)?`;
const AMOUNT_ONLY = new RegExp(`^${AMOUNT}$`, 'i');
const AMOUNT_THEN_NAME = new RegExp(String.raw`^(${AMOUNT})\s+(\S.*)$`, 'i'); // "80 gas refill"
const NAME_THEN_AMOUNT = new RegExp(String.raw`^(.*?\S)\s+(${AMOUNT})$`, 'i'); // "gas refill 80"

// NUMERIC(12,2) holds up to 9,999,999,999.99; anything near that is a typo.
const MAX_AMOUNT = 999_999_999;

/**
 * Reads a field that should be just an amount. Strict on purpose: "-50",
 * "3 for 40", "1.2.3" or "0" return null instead of being guessed at.
 *   "GHS 1,450" -> 1450    "40" -> 40    "12.5 cedis" -> 12.5
 */
export function parseAmount(input: string): number | null {
  const trimmed = input.trim();
  if (!AMOUNT_ONLY.test(trimmed)) return null;
  const value = parseFloat(trimmed.replace(/[^\d.]/g, ''));
  return value > 0 && value <= MAX_AMOUNT ? value : null;
}

/**
 * Like splitPipeArgs, for commands that take an amount (or quantity) and a
 * name. Either order works, with or without a separator:
 *   "80 gas refill", "gas refill 80", "80 | gas refill", "Kwame | 50"
 *     -> amount first: ["80", "gas refill"] / ["50", "Kwame"]
 * (Not for SALE, where "3 Fried Rice" means quantity.)
 */
export function splitAmountFirst(rest: string): (string | undefined)[] {
  const fields = splitPipeArgs(rest);
  const [first, second] = fields;
  if (!first || parseAmount(first) !== null) return fields;

  const lead = first.match(AMOUNT_THEN_NAME);
  if (lead && parseAmount(lead[1]) !== null) return [lead[1], lead[2], ...fields.slice(1)];

  const trail = first.match(NAME_THEN_AMOUNT);
  if (trail && parseAmount(trail[2]) !== null) return [trail[2], trail[1], ...fields.slice(1)];

  if (second && parseAmount(second) !== null) return [second, first, ...fields.slice(2)];
  return fields;
}

export interface SaleLead {
  quantity: number;
  amount?: number; // total; absent means "work it out from the saved price"
  product?: string; // set when the product name was in the first field
}

/**
 * Reads the first field of a SALE:
 *   "150", "GHS 150", "150 cedis"   -> { quantity: 1, amount: 150 }
 *   "3x50", "3 x GHS 12.50"          -> { quantity: 3, amount: 150 / 37.5 }
 *   "3 Fried Rice", "3x Fried Rice"  -> { quantity: 3, product: "Fried Rice" }
 *   "Fried Rice 150", "7up 10"       -> { quantity: 1, amount: 150, product: ... }
 * Returns null if it can't make sense of it ("3 50" is ambiguous: 350? 3 at 50?).
 */
export function parseSaleLead(field: string): SaleLead | null {
  const f = field.trim();

  const total = parseAmount(f);
  if (total !== null) return { quantity: 1, amount: total };

  // Quantity first. The number must be followed by "x" or a space, so a name
  // like "7up" isn't read as 7 of "up".
  const q = f.match(/^(\d[\d,]*(?:\.\d+)?)(\s*[x×*](?=\s|\d)\s*|\s+)(.+)$/i);
  if (q) {
    const quantity = parseFloat(q[1].replace(/,/g, ''));
    if (!(quantity > 0)) return null;
    const unitPrice = parseAmount(q[3]);
    if (unitPrice !== null) {
      return /[x×*]/i.test(q[2]) ? { quantity, amount: Math.round(quantity * unitPrice * 100) / 100 } : null;
    }
    return { quantity, product: q[3].trim() };
  }

  // Name first, total last: "Fried Rice 150".
  const t = f.match(NAME_THEN_AMOUNT);
  const amount = t ? parseAmount(t[2]) : null;
  if (t && amount !== null) return { quantity: 1, amount, product: t[1] };

  return null;
}

export interface SaleReading {
  product: string;
  customer?: string;
  payment?: string;
  amount?: number; // a total typed inside the phrase ("jollof kwame 150 momo")
}

// Joining words people type between the parts ("3 jollof to Kwame for 150 by momo").
// "with" is deliberately not here: it's part of product names like "jollof with chicken".
const FILLER_WORDS = new Set(['to', 'for', 'by', 'via', 'on', 'using', 'paid']);

/**
 * Splits a sale typed without separators ("fried rice ama momo") into
 * product, customer and payment, using what the shop already knows:
 *   1. a known payment word at the end is the payment ("momo", "cash", "credit")
 *   2. the longest known product name at the start is the product
 *   3. otherwise, a known customer name at the end is the customer
 * Whatever follows the product is the customer. When none of that settles it
 * (new product and new customer), returns both possible readings so the
 * owner can pick; once the product is known, the same message reads directly.
 * Joining words ("to", "for", "by"...) are skipped, and a total typed among the
 * parts is picked up: "jollof to Kwame for 150 momo" -> jollof, Kwame, 150, momo.
 */
export function splitSalePhrase(
  phrase: string,
  known: { products: string[]; customers: string[]; payments: string[] }
): SaleReading[] {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
  const products = new Set(known.products.map(norm));
  const customers = new Set(known.customers.map(norm));
  const payments = new Set(known.payments.map(norm));
  const all = phrase.trim().split(/\s+/);
  const kept = all.filter((w) => !FILLER_WORDS.has(w.toLowerCase()));
  const words = kept.length ? kept : all;
  const join = (w: string[]) => w.join(' ');

  // Take one or two words off the end if they're a payment method / an amount.
  // Always leaves at least one word for the product.
  let payment: string | undefined;
  let amount: number | undefined;
  const takePayment = () => {
    for (const n of [2, 1]) {
      // Two-word methods first ("mobile money", "pay later").
      if (!payment && words.length > n && payments.has(norm(join(words.slice(-n))))) payment = join(words.splice(-n));
    }
  };
  takePayment();
  for (const n of [2, 1]) {
    // "GHS 150" / "150 cedis" before a bare "150".
    const value = words.length > n ? parseAmount(join(words.slice(-n))) : null;
    if (amount === undefined && value !== null) {
      amount = value;
      words.splice(-n);
    }
  }
  takePayment(); // "jollof kwame momo 150": payment before the amount

  const reading = (product: string[], customer: string[]): SaleReading => ({
    product: join(product),
    ...(customer.length ? { customer: join(customer) } : {}),
    ...(payment ? { payment } : {}),
    ...(amount !== undefined ? { amount } : {}),
  });

  if (words.length === 1) return [reading(words, [])];
  for (let k = words.length; k >= 1; k--) {
    if (products.has(norm(join(words.slice(0, k))))) return [reading(words.slice(0, k), words.slice(k))];
  }
  for (let k = 1; k < words.length; k++) {
    if (customers.has(norm(join(words.slice(k))))) return [reading(words.slice(0, k), words.slice(k))];
  }
  return [reading(words, []), reading(words.slice(0, -1), words.slice(-1))];
}

/** Edit distance between two strings (insert/delete/replace one character = 1). */
function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/**
 * The candidate that `name` is probably a typo of ("fried rce" -> "Fried Rice"),
 * or null. Allows about one wrong letter per four; exact matches return null
 * because they aren't typos.
 */
export function closestMatch(name: string, candidates: string[]): string | null {
  const target = name.toLowerCase();
  let best: string | null = null;
  let bestDistance = Infinity;
  for (const candidate of candidates) {
    const d = editDistance(target, candidate.toLowerCase());
    if (d < bestDistance) {
      best = candidate;
      bestDistance = d;
    }
  }
  const allowed = Math.max(1, Math.floor(target.length / 4));
  return bestDistance > 0 && bestDistance <= allowed ? best : null;
}

/** A name typed in quotes is taken exactly as written (skips "did you mean"). */
export function unquote(name: string): { name: string; exact: boolean } {
  const m = name.match(/^["“”'](.*)["“”']$/);
  return m ? { name: m[1].trim(), exact: true } : { name, exact: false };
}

export function formatGHS(amount: number): string {
  return `GHS ${amount.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
