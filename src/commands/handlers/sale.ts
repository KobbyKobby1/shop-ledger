import { db } from '../../db/pool';
import { adjustStock } from '../../db/products';
import { isCreditPayment, getBalance } from '../../db/credit';
import { splitPipeArgs, parseSaleLead, formatGHS, splitSalePhrase, SaleReading } from '../parser';
import { resolveProduct, resolveCustomer, knownSaleWords } from '../names';
import { CommandHandler, ReplyOption, afterRecord } from '../types';

const USAGE = `Couldn't read that. Formats:
SALE <amount> | <product> | <customer> | <payment>
SALE <qty> <product> | <customer> | <payment>  (uses your saved PRICE)
SALE <qty>x<price> | <product> | <customer> | <payment>
e.g. SALE 150 | Fried Rice | Ama | MoMo
e.g. SALE 3 Fried Rice | Ama | MoMo
e.g. SALE Fried Rice 150
On credit: SALE 150 | Fried Rice | Kwame | CREDIT`;

// Warn when tracked stock drops to this or below.
// ponytail: one threshold for every product; make it per-product if owners ask.
const LOW_STOCK = 5;

// "SALE 150 rice" with a saved price means 150 plates. At or above this many,
// offer a one-tap fix in case they meant GHS 150.
const BIG_QUANTITY = 20;

/**
 * SALE <amount> | <product> | <customer> | <payment>
 * SALE <qty> <product> | <customer> | <payment>      -> amount = qty x saved price
 * SALE <qty>x<unit price> | <product> | <customer> | <payment>
 * SALE <product> <amount> | <customer> | <payment>
 * Only the amount (or quantity) and product are required.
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

  // This sale's message rewritten with separators, for one-tap buttons. Keeps
  // whatever came before the details, e.g. "EDIT SALE #12 ". `asTotal` turns the
  // leading number into the total amount ("150 rice" -> "150 | rice").
  const resendAs = (r: SaleReading, asTotal = false): string | null => {
    const at = rawMessage.lastIndexOf(rest);
    if (at === -1) return null;
    let head: string[];
    if (asTotal || lead.amount !== undefined) {
      head = [String(asTotal ? lead.quantity : lead.amount), r.product];
    } else if (r.amount !== undefined) {
      // Quantity and a total ("3 jollof ... 150"): send as 3x50 so both survive,
      // unless the unit price isn't a whole number of pesewas.
      const unit = r.amount / lead.quantity;
      head = Number.isInteger(Math.round(unit * 1e6) / 1e4) ? [`${lead.quantity}x${unit}`, r.product] : [String(r.amount), r.product];
    } else {
      head = [`${lead.quantity} ${r.product}`];
    }
    const details = [...head, r.customer ?? '', r.payment ?? ''].join(' | ').replace(/(\s\|\s)+$/, '');
    const text = rawMessage.slice(0, at) + details + rawMessage.slice(at + rest.length);
    return text.length <= 256 ? text : null; // WhatsApp's button id limit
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

  const productResult = await resolveProduct(business.id, productName, rawMessage);
  if ('reply' in productResult) return productResult.reply;
  const { product } = productResult;

  let customer = null;
  if (customerName) {
    const customerResult = await resolveCustomer(business.id, customerName, rawMessage, true);
    if ('reply' in customerResult) return customerResult.reply;
    customer = customerResult.customer;
  }

  let amount = lead.amount ?? phraseAmount ?? null;
  if (amount === null) {
    if (product.price === null) {
      const text = `No price saved for ${product.name} yet, so I can't work out ${lead.quantity} × ${product.name}.\nSave one with: PRICE ${product.name} 50`;
      const asTotal = resendAs({ product: productName, customer: customerName, payment: paymentMethod }, true);
      return asTotal
        ? { text: `${text}\nOr was GHS ${lead.quantity} the total? Tap below.`, options: [{ id: asTotal, title: `It was GHS ${lead.quantity}` }] }
        : `${text}\nor send the total: SALE ${product.name} ${lead.quantity}`;
    }
    amount = Math.round(lead.quantity * parseFloat(product.price) * 100) / 100;
  }

  await ctx?.beforeSave?.();

  // Stock that was never registered via STOCK ADD just goes negative; the
  // low-stock warning below only speaks up for products whose stock is tracked.
  const updated = await adjustStock(product.id, -lead.quantity);

  const { rows: inserted } = await db.query<{ id: string }>(
    `INSERT INTO sales (business_id, customer_id, product_id, product_name_raw, amount, quantity, payment_method, raw_message)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id`,
    [business.id, customer?.id ?? null, product.id, productName, amount, lead.quantity, onCredit ? 'Credit' : paymentMethod ?? null, rawMessage]
  );
  const saleId = inserted[0].id;

  const [{ rows: totals }, { rows: tracked }] = await Promise.all([
    db.query<{ total: string }>(
      `SELECT COALESCE(SUM(amount), 0) AS total FROM sales
       WHERE business_id = $1 AND created_at::date = current_date`,
      [business.id]
    ),
    db.query('SELECT 1 FROM stock_movements WHERE product_id = $1 LIMIT 1', [product.id]),
  ]);
  const owes = onCredit && customer ? await getBalance(business.id, customer.id) : null;

  const stockLeft = parseFloat(updated.stock_quantity);
  let stockWarning: string | null = null;
  if (tracked.length > 0 && stockLeft <= LOW_STOCK) {
    stockWarning =
      stockLeft <= 0
        ? `⚠️ ${product.name} is out of stock (${stockLeft}). Send STOCK ADD when you restock.`
        : `⚠️ Only ${stockLeft} ${product.name} left`;
  }

  // Price-derived amount with a big quantity: maybe they meant a total.
  const extra: ReplyOption[] = [];
  const bigQuantity = lead.amount === undefined && phraseAmount === undefined && lead.quantity >= BIG_QUANTITY;
  if (bigQuantity) {
    const corrected = [String(lead.quantity), productName, customerName ?? '', paymentMethod ?? '']
      .join(' | ')
      .replace(/(\s\|\s)+$/, '');
    extra.push({ id: `EDIT SALE #${saleId} ${corrected}`, title: `It was GHS ${lead.quantity}` });
  }

  const text = [
    `Sale #${saleId} recorded`,
    `Amount: ${formatGHS(amount)}`,
    `Product: ${product.name}${lead.quantity !== 1 ? ` x${lead.quantity}` : ''}`,
    customer ? `Customer: ${customer.name}` : null,
    paymentMethod ? `Payment: ${onCredit ? 'Credit' : paymentMethod}` : null,
    owes !== null && customer ? `${customer.name} now owes: ${formatGHS(owes)}` : null,
    `Today's sales: ${formatGHS(parseFloat(totals[0].total))}`,
    stockWarning,
    bigQuantity ? `(That's ${lead.quantity} × ${product.name}. Meant GHS ${lead.quantity} in total? Tap below.)` : null,
  ]
    .filter(Boolean)
    .join('\n');
  return afterRecord(text, 'sale', saleId, extra);
};
