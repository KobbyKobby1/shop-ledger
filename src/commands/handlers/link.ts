import { getPrices, sizedProducts, ProductPrice } from '../../db/products';
import { formatGHS, formatPrices, matchPrice, parseSaleLead, splitPipeArgs, splitSalePhrase, splitSizeLabel } from '../parser';
import { knownSaleWords, resolveProduct } from '../names';
import { createSaleLink, linkUrl } from '../../payments/links';
import { maxOnlineOrder, paystackConfigured } from '../../payments/paystack';
import { CommandHandler, Reply, ReplyOption } from '../types';
import { db } from '../../db/pool';

const USAGE = `Couldn't read that. e.g.
LINK 2 jollof (uses your saved price)
LINK 2 large jollof
LINK jollof for 60
LINK 3x50 | waakye`;

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * LINK <what is being sold>  -> a payment link to send the customer. They open
 * it, type their name and number, and pay by MoMo or card; the sale records
 * itself, stock updates and their details are saved. Reads the item the way
 * SALE does (quantity, size, saved prices, "for <amount>").
 */
export const handleLink: CommandHandler = async (business, rest, rawMessage) => {
  if (!paystackConfigured()) return 'Payment links aren’t set up yet (the Paystack key is missing).';
  // Money goes straight to the vendor (split payment), so they must say where first.
  const { rows: payout } = await db.query<{ paystack_subaccount: string | null }>('SELECT paystack_subaccount FROM businesses WHERE id = $1', [business.id]);
  if (business.payments_paused) {
    return 'Payment links are paused on your account. Send CASES to see if a refund case needs your attention, or SUPPORT to talk to us.';
  }
  if (!payout[0]?.paystack_subaccount) {
    return `First tell me where to pay you. Customers’ payments go straight to your account, e.g.
PAYOUT MTN 0551234567
(or Telecel, AirtelTigo, or your bank name and account number)`;
  }

  const [leadRaw, ...fields] = splitPipeArgs(rest);
  const lead = leadRaw ? parseSaleLead(leadRaw) : null;
  let productName = lead?.product ?? fields[0];
  if (!lead || !productName) return USAGE;

  // "jollof for 60" / "2 jollof for 120": the amount can sit among the words.
  let phraseAmount: number | undefined;
  if (lead.product && /\s/.test(lead.product)) {
    const [reading] = splitSalePhrase(lead.product, await knownSaleWords(business.id));
    productName = reading.product;
    phraseAmount = reading.amount;
  }

  const sized = splitSizeLabel(productName, await sizedProducts(business.id));
  const resolved = await resolveProduct(business.id, sized.name, rawMessage);
  if ('reply' in resolved) return resolved.reply;
  const { product } = resolved;

  const prices = await getPrices(product.id);
  const quantity = lead.quantity;
  let amount = lead.amount ?? phraseAmount ?? null;
  let used: ProductPrice | null = null;

  if (amount === null) {
    used = (sized.label ? prices.find((p) => p.label?.toLowerCase() === sized.label!.toLowerCase()) : undefined) ?? (prices.length === 1 ? prices[0] : null);
    if (!used && prices.length > 1) {
      const reply: Reply = {
        text: `Which ${product.name}? (${formatPrices(prices)})`,
        options: prices.slice(0, 10).map(
          (p): ReplyOption => ({
            id: `LINK ${quantity}x${p.price} | ${product.name}`,
            title: `${p.label ? `${p.label} ` : ''}${formatGHS(p.price)}`.slice(0, 24),
            description: `${quantity} × ${formatGHS(p.price)} = ${formatGHS(quantity * p.price)}`,
          })
        ),
      };
      return reply;
    }
    if (!used) return `No price saved for ${product.name}. Send the amount too, e.g. LINK ${quantity} ${product.name} for 60`;
    amount = round2(quantity * used.price);
  } else {
    used = matchPrice(round2(amount / quantity), prices);
  }

  const label = used?.label ?? sized.label ?? null;
  if (amount > maxOnlineOrder()) {
    return `${formatGHS(amount)} is more than one online payment can be (up to ${formatGHS(maxOnlineOrder())}). For an order that size, take the payment directly, or send a few smaller links.`;
  }
  const code = await createSaleLink(business.id, { productId: product.id, productName: product.name, quantity, label, amount });
  const what = `${quantity !== 1 ? `${quantity} × ` : ''}${product.name}${label ? ` (${label})` : ''}`;
  return [
    `Here's your payment link for ${what}: *${formatGHS(amount)}*`,
    linkUrl(code),
    '',
    "Send it to your customer. They can pay by MoMo or card, and I'll tell you the moment they do. The sale saves itself.",
  ].join('\n');
};
