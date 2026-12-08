import { db } from '../../db/pool';
import { adjustStock, addPrice, getPrices, sizedProducts, ProductPrice } from '../../db/products';
import { isCreditPayment, getBalance } from '../../db/credit';
import {
  splitPipeArgs,
  parseSaleLead,
  formatGHS,
  formatPrices,
  splitSalePhrase,
  splitSizeLabel,
  matchPrice,
  SaleReading,
} from '../parser';
import { resolveProduct, resolveCustomer, knownSaleWords } from '../names';
import { CommandHandler, ReplyOption, afterRecord } from '../types';

const USAGE = `Couldn't read that. Formats:
SALE <amount> | <product> | <customer> | <payment>
SALE <qty> <product> | <customer> | <payment>  (uses your saved PRICE)
SALE <qty>x<price> | <product> | <customer> | <payment>
e.g. SALE 150 | Fried Rice | Ama | MoMo
e.g. SALE 3 Fried Rice | Ama | MoMo
e.g. sold 3 jollof to Kwame for 150 momo
On credit: SALE 150 | Fried Rice | Kwame | CREDIT`;

// Warn when tracked stock drops to this or below.
// ponytail: one threshold for every product; make it per-product if owners ask.
const LOW_STOCK = 5;

// "SALE 150 rice" with a saved price means 150 plates. At or above this many,
// offer a one-tap fix in case they meant GHS 150.
const BIG_QUANTITY = 20;

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * SALE <amount> | <product> | <customer> | <payment>
 * SALE <qty> <product> | <customer> | <payment>      -> amount = qty x saved price
 * SALE <qty>x<unit price> | <product> | <customer> | <payment>
 * SALE <product> <amount> | <customer> | <payment>
 * sold 3 jollof to Kwame for 150 momo                -> no separators needed
 * Only the amount (or quantity) and product are required.
 *
 * Prices: a product can have several (jollof 30 / 40 / 50, maybe named sizes).
 * With an amount, the price per item is matched to that list; the first sale of
 * a product with no prices saves its price; a price not on the list is recorded
 * as charged, with a [Save as new price] button (discounts shouldn't pile up as
 * prices). Without an amount, the price comes from the size typed ("large
 * jollof"), the product's only price, or a question with a button per price.
 */
export const handleSale: CommandHandler = async (business, rest, rawMessage, ctx) => {
  const [leadRaw, ...fields] = splitPipeArgs(rest);
  let lead = leadRaw ? parseSaleLead(leadRaw) : null;
  // "lip gloss to Akos for 40 cash": product first, the amount among the words.
  // Hand the whole phrase to the splitter below, which picks the amount out.
  if (!lead && leadRaw && fields.length === 0 && /\s/.test(leadRaw)) {
    const [reading] = splitSalePhrase(leadRaw, await knownSaleWords(business.id));
    if (reading.amount !== undefined) lead = { quantity: 1, product: leadRaw };
  }
  if (!lead) return USAGE;

  // When the product name came in the first field, the remaining fields move up one.
  let productName = lead.product ?? fields.shift();
  let [customerName, paymentMethod] = fields;
  if (!productName) return USAGE;

  // This sale's message with its details replaced, for one-tap buttons. Keeps
  // whatever came before the details, e.g. "EDIT SALE #12 ".
  const resend = (head: string[], r: { customer?: string; payment?: string }): string | null => {
    const at = rawMessage.lastIndexOf(rest);
    if (at === -1) return null;
    const details = [...head, r.customer ?? '', r.payment ?? ''].join(' | ').replace(/(\s\|\s)+$/, '');
    const text = rawMessage.slice(0, at) + details + rawMessage.slice(at + rest.length);
    return text.length <= 256 ? text : null; // WhatsApp's button id limit
  };
  // Quantity + price each as "3x50 | product", so both survive the resend.
  const withUnit = (unit: number, product: string) =>
    Number.isInteger(Math.round(unit * 1e6) / 1e4) ? [`${lead.quantity}x${unit}`, product] : [String(round2(unit * lead.quantity)), product];
  // `asTotal` turns the leading number into the total ("150 rice" -> "150 | rice").
  const resendAs = (r: SaleReading, asTotal = false): string | null => {
    let head: string[];
    if (asTotal || lead.amount !== undefined) head = [String(asTotal ? lead.quantity : lead.amount), r.product];
    else if (r.amount !== undefined) head = withUnit(r.amount / lead.quantity, r.product);
    else head = [`${lead.quantity} ${r.product}`];
    return resend(head, r);
  };

  // No separators ("3 jollof to kwame for 150 momo"): use known names to split it.
  let phraseAmount: number | undefined; // a total typed among the words
  if (lead.product && fields.length === 0 && /\s/.test(lead.product)) {
    const readings = splitSalePhrase(lead.product, await knownSaleWords(business.id));
    if (readings.length > 1) {
      const ids = readings.map((r) => resendAs(r));
      const describe = (r: SaleReading) =>
        [
          `product "${r.product}"`,
          r.customer && `customer "${r.customer}"`,
          (r.amount ?? lead.amount) !== undefined && `amount ${formatGHS((r.amount ?? lead.amount)!)}`,
          r.payment && `payment ${r.payment}`,
        ]
          .filter(Boolean)
          .join(', ');
      const text = [
        'Which did you mean?',
        ...readings.map((r, i) => `${i + 1}) ${describe(r)}`),
        '(Commas between the parts skip this question: s 150, fried rice, ama, momo)',
      ].join('\n');
      if (ids.some((id) => id === null)) return `${text}\n\nPlease send it again with commas.`;
      return { text, options: readings.map((_, i) => ({ id: ids[i]!, title: `Option ${i + 1}` })) };
    }
    ({ product: productName, customer: customerName, payment: paymentMethod, amount: phraseAmount } = readings[0]);
  }

  const onCredit = isCreditPayment(paymentMethod);
  if (onCredit && !customerName) {
    return `Credit sales need a customer name so you know who owes you:\nSALE 150 | ${productName} | Kwame | CREDIT`;
  }

  // "large jollof" -> product jollof, size large (only for sizes the shop has named).
  const sized = splitSizeLabel(productName, await sizedProducts(business.id));
  const productResult = await resolveProduct(business.id, sized.name, rawMessage);
  if ('reply' in productResult) return productResult.reply;
  const { product } = productResult;

  let customer = null;
  if (customerName) {
    const customerResult = await resolveCustomer(business.id, customerName, rawMessage, true);
    if ('reply' in customerResult) return customerResult.reply;
    customer = customerResult.customer;
  }

  const prices = await getPrices(product.id);
  const sizePrice = sized.label ? prices.find((p) => p.label?.toLowerCase() === sized.label!.toLowerCase()) : undefined;
  let amount = lead.amount ?? phraseAmount ?? null;
  let used: ProductPrice | null = null; // the listed price this sale was made at
  let learnPrice: number | null = null; // first sale of a product with no prices: save its price
  let priceNote: string | null = null;
  const extra: ReplyOption[] = [];

  if (amount === null) {
    // Quantity only: take the price from the size typed, the only price, or ask.
    used = sizePrice ?? (prices.length === 1 ? prices[0] : null);
    if (!used && prices.length > 1) {
      const options = prices.slice(0, 10).map((p) => ({
        id: resend(withUnit(p.price, product.name), { customer: customerName, payment: paymentMethod }),
        title: `${p.label ? `${p.label} ` : ''}${formatGHS(p.price)}`.slice(0, 24),
        description: `${lead.quantity} × ${formatGHS(p.price)} = ${formatGHS(lead.quantity * p.price)}`,
      }));
      const text = `Which ${product.name}? (${formatPrices(prices)})`;
      if (options.some((o) => o.id === null)) return `${text}\nSend it again with the price, e.g. sold ${lead.quantity} ${product.name} for ${lead.quantity * prices[0].price}`;
      return { text, options: options as ReplyOption[] };
    }
    if (!used) {
      const text = [
        `No price saved for ${product.name} yet. How much was it in total?`,
        `e.g. sold ${lead.quantity} ${product.name}${customerName ? ` to ${customerName}` : ''} for 100${paymentMethod ? ` ${paymentMethod}` : ''}`,
        `(I'll remember the price for next time.)`,
      ].join('\n');
      // A bigger number may have been the total, not a quantity ("s 40 kelewele").
      // ponytail: 10 is a guess at where a number stops looking like a quantity.
      const asTotal = lead.quantity >= 10 ? resendAs({ product: productName, customer: customerName, payment: paymentMethod }, true) : null;
      return asTotal
        ? { text: `${text}\nOr was GHS ${lead.quantity} the total? Tap below.`, options: [{ id: asTotal, title: `It was GHS ${lead.quantity}` }] }
        : text;
    }
    amount = round2(lead.quantity * used.price);
  } else {
    // An amount was given: work out the price per item and match it to the list.
    const unit = round2(amount / lead.quantity);
    used = sizePrice && Math.abs(sizePrice.price - unit) < 0.005 ? sizePrice : matchPrice(unit, prices);
    if (prices.length === 0) {
      learnPrice = unit;
      priceNote = `Saved ${product.name} at ${formatGHS(unit)} each.`;
    } else if (!used) {
      priceNote = `${formatGHS(unit)} each isn't one of your usual ${product.name} prices (${formatPrices(prices)}), so I've recorded what you charged.`;
      extra.push({ id: `PRICE ADD ${product.name} ${unit}`, title: 'Save as new price' });
    }
  }

  await ctx?.beforeSave?.();

  // Stock that was never registered via STOCK ADD just goes negative; the
  // low-stock warning below only speaks up for products whose stock is tracked.
  const updated = await adjustStock(product.id, -lead.quantity);
  if (learnPrice !== null) await addPrice(product.id, learnPrice);

  const sizeLabel = used?.label ?? sized.label ?? null;
  const { rows: inserted } = await db.query<{ id: string; number: number }>(
    `INSERT INTO sales (business_id, customer_id, product_id, product_name_raw, amount, quantity, payment_method, price_label, raw_message)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id, number`,
    [business.id, customer?.id ?? null, product.id, productName, amount, lead.quantity, onCredit ? 'Credit' : paymentMethod ?? null, sizeLabel, rawMessage]
  );
  const saleNo = inserted[0].number; // per shop: 1, 2, 3...

  const [{ rows: totals }, { rows: tracked }] = await Promise.all([
    db.query<{ total: string; ever: string }>(
      `SELECT COALESCE(SUM(amount) FILTER (WHERE created_at::date = current_date), 0) AS total, COUNT(*) AS ever FROM sales
       WHERE business_id = $1 AND voided_at IS NULL`,
      [business.id]
    ),
    db.query('SELECT 1 FROM stock_movements WHERE product_id = $1 AND voided_at IS NULL LIMIT 1', [product.id]),
  ]);
  const owes = onCredit && customer ? await getBalance(business.id, customer.id) : null;

  const stockLeft = parseFloat(updated.stock_quantity);
  let stockWarning: string | null = null;
  if (tracked.length > 0 && stockLeft <= LOW_STOCK) {
    stockWarning =
      stockLeft <= 0
        ? `⚠️ You're out of ${product.name} now. When you restock, send e.g. STOCK ADD 20 ${product.name}`
        : `⚠️ Only ${stockLeft} ${product.name} left.`;
  }

  // Price-derived amount with a big quantity: maybe they meant a total.
  const bigQuantity = lead.amount === undefined && phraseAmount === undefined && lead.quantity >= BIG_QUANTITY;
  if (bigQuantity) {
    const corrected = [String(lead.quantity), productName, customerName ?? '', paymentMethod ?? '']
      .join(' | ')
      .replace(/(\s\|\s)+$/, '');
    extra.push({ id: `EDIT SALE #${saleNo} ${corrected}`, title: `It was GHS ${lead.quantity}` });
  }

  const unit = round2(amount / lead.quantity);
  const item = `${lead.quantity !== 1 ? `${lead.quantity} × ` : ''}${product.name}${sizeLabel ? ` (${sizeLabel})` : ''}${lead.quantity !== 1 ? ` @ ${formatGHS(unit)}` : ''}`;
  // New sellers get a tip on the shorter way to type; after a few sales it's noise.
  const newSeller = parseInt(totals[0].ever, 10) <= 3;
  const text = [
    `✅ Sale #${saleNo} saved: *${formatGHS(amount)}*`,
    [item, customer?.name, onCredit ? 'on credit' : paymentMethod].filter(Boolean).join(' · '),
    owes !== null && customer ? `${customer.name} now owes you *${formatGHS(owes)}*` : null,
    stockWarning,
    priceNote && learnPrice !== null && newSeller ? `${priceNote} Next time, "sold 2 ${product.name}" is enough.` : priceNote,
    bigQuantity ? `That's ${lead.quantity} × ${product.name}. Did you mean GHS ${lead.quantity} in total? Tap below.` : null,
    '',
    `Today so far: ${formatGHS(parseFloat(totals[0].total))}`,
  ]
    .filter((l) => l !== null)
    .join('\n');
  // WhatsApp allows 3 buttons: Undo, one extra, Today's report. Offer the receipt when the slot is free.
  if (!extra.length) extra.push({ id: `RECEIPT ${saleNo}`, title: 'Receipt' });
  return afterRecord(text, 'sale', String(saleNo), extra);
};
