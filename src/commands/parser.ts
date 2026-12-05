/**
 * Splits the first "word" off a message to get the command keyword, e.g.
 *   "SALE 150 | Fried Rice | Ama | MoMo"  ->  { command: "SALE", rest: "150 | Fried Rice | Ama | MoMo" }
 */
export function splitCommand(text: string): { command: string; rest: string } {
  // The keyword ends at a space, a field separator or a colon, so
  // "DELIVERY, Kwame", "SALE|150" and "NEW: black sneakers" work too.
  const m = text.trim().match(/^([^\s|,:]*)[\s|,:]*([\s\S]*)$/)!;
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
  const join = (w: string[]) => w.join(' ');

  // "to" (or "for" + a name rather than an amount) marks where the customer
  // starts: "jollof to Kwame for 120 momo" -> product "jollof", customer "Kwame",
  // even when both are new. Everything before the marker is the product.
  const isMoney = (w?: string) => w !== undefined && (parseAmount(w) !== null || /^(ghs|gh₵|gh¢|ghc|₵|¢)$/i.test(w));
  const marker = all.findIndex(
    (w, i) => i > 0 && i + 1 < all.length && (/^to$/i.test(w) || (/^for$/i.test(w) && !isMoney(all[i + 1])))
  );
  const productWords = all.slice(0, Math.max(marker, 0)).filter((w) => !FILLER_WORDS.has(w.toLowerCase()));
  if (marker > 0 && productWords.length) {
    // The part after the marker is "customer [amount] [payment]". With no known
    // names passed in, its first reading keeps every remaining word as one
    // name, so "to Kofi Mensah" stays "Kofi Mensah".
    const [after] = splitSalePhrase(all.slice(marker + 1).join(' '), { products: [], customers: [], payments: known.payments });
    return [
      {
        product: join(productWords),
        customer: after.product,
        ...(after.payment ? { payment: after.payment } : {}),
        ...(after.amount !== undefined ? { amount: after.amount } : {}),
      },
    ];
  }

  const kept = all.filter((w) => !FILLER_WORDS.has(w.toLowerCase()));
  const words = kept.length ? kept : all;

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

export interface PricePoint {
  price: number;
  label?: string | null; // size name: "small", "large"...
}

/** The price point a sale's price-per-item matches (to the pesewa), or null. */
export function matchPrice<T extends PricePoint>(unit: number, prices: T[]): T | null {
  return prices.find((p) => Math.abs(p.price - unit) < 0.005) ?? null;
}

/** "small GHS 30 · medium GHS 40 · large GHS 50", or "GHS 30 · GHS 40" without size names. */
export function formatPrices(prices: PricePoint[]): string {
  return prices.map((p) => `${p.label ? `${p.label} ` : ''}${formatGHS(p.price)}`).join(' · ');
}

/**
 * Separates a size name from a product name using the shop's named sizes:
 * "large jollof" / "jollof large" -> { name: "jollof", label: "large" }.
 * Anything else comes back unchanged.
 */
export function splitSizeLabel(typed: string, sized: { product: string; label: string }[]): { name: string; label?: string } {
  const t = typed.trim().toLowerCase().replace(/\s+/g, ' ');
  for (const { product, label } of sized) {
    const p = product.toLowerCase();
    const l = label.toLowerCase();
    if (t === `${l} ${p}` || t === `${p} ${l}`) return { name: product, label };
  }
  return { name: typed };
}

/**
 * Reads PRICE's text into a product and its prices, in any of these shapes:
 *   "jollof 30"                         -> jollof: 30
 *   "jollof 30 40 50", "jollof 30, 40"  -> jollof: 30, 40, 50
 *   "jollof small 30, medium 40, large 50"  (size, then price)
 *   "jollof 30 small, 40 medium"            (price, then size)
 *   "50 jollof"                         -> jollof: 50 (amount first)
 * `knownProducts` settles where the name ends when a size follows it
 * ("jollof small 30" with jollof known = jollof, size small).
 */
export function parsePriceList(
  text: string,
  knownProducts: string[] = []
): { product: string; prices: { price: number; label?: string }[] } | null {
  const tokens = text
    .replace(/[|,]/g, ' ')
    .split(/\s+/)
    .filter((t) => t && !/^(ghs|gh₵|gh¢|ghc|₵|¢|cedis?)$/i.test(t))
    .map((t) => t.replace(/^(ghs|gh₵|gh¢|ghc|₵|¢)/i, ''));
  const isAmount = tokens.map((t) => parseAmount(t) !== null);
  const firstAmount = isAmount.indexOf(true);
  if (firstAmount === -1) return null;

  // Amount first, a single price: "50 jollof".
  if (firstAmount === 0) {
    const rest = tokens.slice(1);
    if (!rest.length || rest.some((_, i) => isAmount[i + 1])) return null;
    return { product: rest.join(' '), prices: [{ price: parseAmount(tokens[0])! }] };
  }

  // Words before the first amount, between amounts, and after the last one.
  const groups: string[][] = [[]];
  const amounts: number[] = [];
  tokens.forEach((t, i) => {
    if (isAmount[i]) {
      amounts.push(parseAmount(t)!);
      groups.push([]);
    } else groups[groups.length - 1].push(t);
  });
  const before = groups[0];
  const after = groups[groups.length - 1];
  const between = groups.slice(1, -1);

  // Where does the product name end? Prefer a known product at the start.
  const lowered = before.map((w) => w.toLowerCase()).join(' ');
  const known = knownProducts
    .map((p) => p.toLowerCase())
    .filter((p) => lowered === p || lowered.startsWith(`${p} `))
    .sort((a, b) => b.length - a.length)[0];

  let product: string[];
  let labels: (string | undefined)[];
  if (after.length) {
    // Price then size: "jollof 30 small, 40 medium, 50 large".
    product = before;
    labels = [...between, after].map((g) => (g.length ? g.join(' ') : undefined));
  } else {
    const sizesUsed = between.some((g) => g.length > 0);
    const nameLength = known ? known.split(' ').length : sizesUsed && before.length > 1 ? before.length - 1 : before.length;
    product = before.slice(0, nameLength);
    const firstLabel = before.slice(nameLength);
    labels = [firstLabel, ...between].map((g) => (g.length ? g.join(' ') : undefined));
  }
  if (!product.length) return null;

  const seen = new Set<number>();
  const prices = amounts
    .map((price, i) => ({ price, ...(labels[i] ? { label: labels[i] } : {}) }))
    .filter((p) => !seen.has(p.price) && seen.add(p.price));
  return { product: product.join(' '), prices };
}

/**
 * A phone number in the international digits-only form WhatsApp links need.
 * Local Ghana numbers ("055 123 4567", "0551234567") get 233 in place of the 0;
 * numbers already international ("+233 55...", "23355...") are kept.
 * Returns null if it doesn't look like a phone number.
 * ponytail: assumes Ghana (233) for local numbers; take the country from the shop's own number if shops elsewhere sign up.
 */
export function internationalPhone(input: string): string | null {
  const digits = input.replace(/[\s\-().]/g, '').replace(/^\+/, '');
  if (!/^\d+$/.test(digits)) return null;
  const full = /^0\d{9}$/.test(digits) ? `233${digits.slice(1)}` : digits;
  return full.length >= 10 && full.length <= 15 ? full : null;
}

/** A link that opens WhatsApp to `phone` with `text` already typed in, ready to send. */
export const whatsappLink = (phone: string, text: string) => `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;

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
