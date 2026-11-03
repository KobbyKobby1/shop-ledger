import { db } from '../../db/pool';
import { ensureSlug, shopItems, shopUrl } from '../../payments/shop';
import { paystackConfigured } from '../../payments/paystack';
import { CommandHandler } from '../types';

/**
 * SHOP -> the seller's shop page link. It lists every product with a saved
 * price (sold-out ones greyed); customers order and pay there, and each order
 * records itself, like a payment link with several items.
 */
export const handleShop: CommandHandler = async (business) => {
  if (!paystackConfigured()) return 'Online orders aren’t set up yet (the Paystack key is missing).';
  const { rows } = await db.query<{ paystack_subaccount: string | null }>('SELECT paystack_subaccount FROM businesses WHERE id = $1', [business.id]);
  if (!rows[0]?.paystack_subaccount) {
    return `First tell me where to pay you. Orders are paid straight to your account, e.g.
PAYOUT MTN 0551234567
(or Telecel, AirtelTigo, or your bank name and account number)`;
  }
  const url = shopUrl(await ensureSlug(business));
  const items = await shopItems(business.id);
  if (!items.length) {
    return `🛍️ Your shop page is ready: ${url}\n\nIt's empty for now, because it shows the things you have a price for. Add some, e.g.\nPRICE jollof small 30, medium 40, large 50`;
  }
  const products = new Set(items.map((i) => i.name)).size;
  return [
    `🛍️ Here's your shop page, with ${products} ${products === 1 ? 'product' : 'products'}:`,
    url,
    '',
    "Share it on your WhatsApp status, Instagram bio or ads. Customers pick what they want and pay by MoMo or card. I'll send you each order with their number and delivery address.",
    '',
    'It shows everything you have a PRICE for. Anything you track with STOCK shows as sold out when it runs out.',
  ].join('\n');
};
