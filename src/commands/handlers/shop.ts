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
    return `Your shop page: ${url}\n\nIt's empty for now: it shows products with a saved price. Add some, e.g.\nPRICE jollof small 30, medium 40, large 50`;
  }
  const products = new Set(items.map((i) => i.name)).size;
  return [
    `Your shop page (${products} ${products === 1 ? 'product' : 'products'}):`,
    url,
    '',
    'Put it in your WhatsApp status, Instagram bio or ads. Customers pick what they want and pay by MoMo or card; each order records itself, stock updates, and I send you their number and delivery address.',
    '',
    'It shows everything with a PRICE. Out of stock (STOCK) shows as sold out.',
  ].join('\n');
};
