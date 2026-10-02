import { db } from '../../db/pool';
import { splitAmountFirst, parseAmount, formatGHS } from '../parser';
import { resolveProduct } from '../names';
import { CommandHandler } from '../types';

/**
 * PRICE <amount> | <product>  -> saves the unit price "SALE 3 <product>" uses
 *                                (also: "price fried rice 50", "price 50 fried rice")
 * PRICE                       -> lists saved prices
 */
export const handlePrice: CommandHandler = async (business, rest, rawMessage) => {
  if (!rest) {
    const { rows } = await db.query<{ name: string; price: string }>(
      'SELECT name, price FROM products WHERE business_id = $1 AND price IS NOT NULL ORDER BY name',
      [business.id]
    );
    if (rows.length === 0) return 'No prices saved yet. e.g. PRICE Fried Rice 50';
    return ['Your prices:', ...rows.map((r) => `${r.name} - ${formatGHS(parseFloat(r.price))}`)].join('\n');
  }

  const [amountRaw, productName] = splitAmountFirst(rest);
  const amount = amountRaw ? parseAmount(amountRaw) : null;
  if (amount === null || !productName) {
    return `Couldn't read that. Format:\nPRICE <product> <amount>\ne.g. PRICE Fried Rice 50`;
  }

  const resolved = await resolveProduct(business.id, productName, rawMessage);
  if ('reply' in resolved) return resolved.reply;
  const { product } = resolved;

  await db.query('UPDATE products SET price = $2, updated_at = now() WHERE id = $1', [product.id, amount]);

  return `Price saved: ${product.name} - ${formatGHS(amount)}\nNow you can send: SALE 3 ${product.name}`;
};
