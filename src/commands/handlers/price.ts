import { db } from '../../db/pool';
import { addPrice, getPrices, setPrices } from '../../db/products';
import { formatGHS, formatPrices, parsePriceList } from '../parser';
import { resolveProduct } from '../names';
import { CommandHandler } from '../types';

const USAGE = `Couldn't read that. Formats:
PRICE jollof 30
PRICE jollof 30 40 50 (several prices)
PRICE jollof small 30, medium 40, large 50 (named sizes)`;

/**
 * PRICE <product> <price> [<price>...]   -> sets the product's prices (replaces the old list)
 *   e.g. PRICE jollof 30 40 50, PRICE jollof small 30, medium 40, large 50
 * PRICE ADD <product> <price> [size]     -> adds one price, keeping the others
 *   (what the [Save as new price] button sends)
 * PRICE <product>                        -> that product's prices
 * PRICE                                  -> every product's prices
 */
export const handlePrice: CommandHandler = async (business, rest, rawMessage) => {
  const text = rest.trim();

  if (!text) {
    const { rows } = await db.query<{ name: string; price: string; label: string | null }>(
      `SELECT p.name, pp.price, pp.label FROM product_prices pp JOIN products p ON p.id = pp.product_id
       WHERE p.business_id = $1 ORDER BY lower(p.name), pp.price`,
      [business.id]
    );
    if (rows.length === 0) return 'No prices saved yet. e.g. PRICE jollof 30, or PRICE jollof small 30, medium 40, large 50';
    const byProduct = new Map<string, { price: number; label: string | null }[]>();
    for (const r of rows) {
      if (!byProduct.has(r.name)) byProduct.set(r.name, []);
      byProduct.get(r.name)!.push({ price: parseFloat(r.price), label: r.label });
    }
    return ['Your prices:', ...[...byProduct].map(([name, prices]) => `${name}: ${formatPrices(prices)}`)].join('\n');
  }

  const adding = /^add\s+/i.test(text);
  const { rows: products } = await db.query<{ name: string }>('SELECT name FROM products WHERE business_id = $1', [business.id]);
  const parsed = parsePriceList(adding ? text.replace(/^add\s+/i, '') : text, products.map((p) => p.name));

  if (!parsed) {
    // Just a product name: show its prices.
    const resolved = await resolveProduct(business.id, text, rawMessage);
    if ('reply' in resolved) return resolved.reply;
    const prices = await getPrices(resolved.product.id);
    return prices.length
      ? `${resolved.product.name}: ${formatPrices(prices)}`
      : `No prices saved for ${resolved.product.name}. e.g. PRICE ${resolved.product.name} 30\n\n${USAGE}`;
  }

  const resolved = await resolveProduct(business.id, parsed.product, rawMessage);
  if ('reply' in resolved) return resolved.reply;
  const { product } = resolved;

  if (adding) {
    for (const p of parsed.prices) await addPrice(product.id, p.price, p.label);
  } else {
    await setPrices(product.id, parsed.prices);
  }
  const prices = await getPrices(product.id);
  const example = prices.length > 1
    ? prices.some((p) => p.label)
      ? `Now you can send: sold 2 ${prices.find((p) => p.label)!.label} ${product.name}`
      : `Now you can send: sold 2 ${product.name} (I'll ask which price), or sold 2 ${product.name} for ${prices[0].price * 2}`
    : `Now you can send: sold 3 ${product.name} (= ${formatGHS(prices[0].price * 3)})`;
  return [
    `${adding ? 'Price added' : 'Prices saved'} for ${product.name}: ${formatPrices(prices)}`,
    example,
  ].join('\n');
};
