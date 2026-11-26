import { db } from '../../db/pool';
import { addPrice, changePrice, getPrices, removePrice, setPrices, sizedProducts, PriceMatch } from '../../db/products';
import { formatGHS, formatPrices, parseAmount, parsePriceList, splitSizeLabel } from '../parser';
import { MAX_SIZE_LABEL, resolveProduct } from '../names';
import { CommandHandler, Reply } from '../types';

const USAGE = `I couldn't read that. Here's how prices work:
• PRICE jollof 30 40 50 (set the prices)
• PRICE jollof small 30, medium 40, large 50 (with size names)
• PRICE jollof large 55 (change one size)
• PRICE jollof 50 to 55 (change one price)
• PRICE ADD jollof 35 (add a price)
• PRICE REMOVE jollof large (remove one)`;

/**
 * PRICE <product> <price> [<price>...]  -> sets the product's prices (replaces the list)
 *   e.g. PRICE jollof 30 40 50, PRICE jollof small 30, medium 40, large 50
 * PRICE <product> <size> <price>        -> changes that size only (or adds a new size)
 * PRICE <product> <old> to <new>        -> changes one price
 * PRICE ADD <product> <price> [size]    -> adds a price, keeping the others
 * PRICE REMOVE <product> <price|size>   -> removes one price
 * PRICE SET <product> <price>           -> replaces the whole list, no questions
 * PRICE <product>                       -> that product's prices
 * PRICE                                 -> every product's prices
 * Past sales keep the amount they were recorded at; prices only affect new sales.
 */
export const handlePrice: CommandHandler = async (business, rest, rawMessage) => {
  const text = rest.trim();
  if (!text) return listAll(business.id);

  const mode = text.match(/^(add|remove|delete|set)\s+/i)?.[1].toLowerCase() as 'add' | 'remove' | 'delete' | 'set' | undefined;
  const body = mode ? text.slice(text.indexOf(' ') + 1).trim() : text;
  const { rows } = await db.query<{ name: string }>('SELECT name FROM products WHERE business_id = $1', [business.id]);
  const productNames = rows.map((r) => r.name);

  // Resolves the product named in `name`, with the usual "did you mean" on typos.
  const find = async (name: string) => {
    const r = await resolveProduct(business.id, name, rawMessage);
    return 'reply' in r ? { reply: r.reply } : { product: r.product };
  };

  // --- PRICE REMOVE jollof 27.50 / PRICE REMOVE jollof large ---
  if (mode === 'remove' || mode === 'delete') {
    const byPrice = parsePriceList(body, productNames);
    let name: string;
    let match: PriceMatch;
    if (byPrice && byPrice.prices.length === 1) {
      name = byPrice.product;
      match = { price: byPrice.prices[0].price };
    } else {
      const sized = splitSizeLabel(body, await sizedProducts(business.id));
      if (!sized.label) return `Which price should I remove? e.g. PRICE REMOVE jollof 27.50, or PRICE REMOVE jollof large`;
      name = sized.name;
      match = { label: sized.label };
    }
    const found = await find(name);
    if ('reply' in found) return found.reply!;
    const removed = await removePrice(found.product!.id, match);
    const what = 'price' in match ? formatGHS(match.price) : match.label;
    return removed
      ? withList(`Removed ${what} from ${found.product!.name}.`, found.product!.name, await getPrices(found.product!.id))
      : `${found.product!.name} has no ${what} price. Its prices: ${formatPrices(await getPrices(found.product!.id)) || 'none'}`;
  }

  // --- PRICE jollof 50 to 55 ---
  const change = !mode ? body.match(/^(.*\S)\s+(?:from\s+)?(\S+)\s+to\s+(\S+)$/i) : null;
  if (change && parseAmount(change[2]) !== null && parseAmount(change[3]) !== null) {
    const found = await find(change[1]);
    if ('reply' in found) return found.reply!;
    const [from, to] = [parseAmount(change[2])!, parseAmount(change[3])!];
    const changed = await changePrice(found.product!.id, { price: from }, to);
    const prices = await getPrices(found.product!.id);
    return changed
      ? withList(`Changed ${found.product!.name} from ${formatGHS(from)} to ${formatGHS(to)}.`, found.product!.name, prices)
      : `${found.product!.name} has no ${formatGHS(from)} price. Its prices: ${formatPrices(prices) || 'none'}`;
  }

  // "PRICE jollof large to 55" means the same as "PRICE jollof large 55".
  const parsed = parsePriceList(body.replace(/\s+to\s+(?=\S+$)/i, ' '), productNames);
  if (!parsed) {
    if (mode) return USAGE;
    // Just a product name: show its prices.
    const found = await find(text);
    if ('reply' in found) return found.reply!;
    const prices = await getPrices(found.product!.id);
    return prices.length ? `${found.product!.name}: ${formatPrices(prices)}` : `No prices saved for ${found.product!.name}.\n\n${USAGE}`;
  }

  const longLabel = parsed.prices.find((p) => p.label && p.label.length > MAX_SIZE_LABEL);
  if (longLabel) {
    return `The size name "${longLabel.label!.slice(0, 30)}…" is too long. Please keep size names to ${MAX_SIZE_LABEL} characters or fewer, e.g. small, large, family pack.`;
  }
  const found = await find(parsed.product);
  if ('reply' in found) return found.reply!;
  const product = found.product!;
  const current = await getPrices(product.id);

  if (mode === 'add') {
    for (const p of parsed.prices) await addPrice(product.id, p.price, p.label);
    return withList('Price added.', product.name, await getPrices(product.id));
  }

  if (!mode && parsed.prices.length === 1) {
    const [only] = parsed.prices;
    // --- PRICE jollof large 55: change just that size, or add it as a new size ---
    if (only.label) {
      const changed = await changePrice(product.id, { label: only.label }, only.price);
      if (!changed) await addPrice(product.id, only.price, only.label);
      return withList(changed ? `Changed ${product.name} (${only.label}) to ${formatGHS(only.price)}.` : `Added size ${only.label}.`, product.name, await getPrices(product.id));
    }
    // --- One price with no size, but the product has several: ask before wiping the list ---
    if (current.length > 1) {
      const p = only.price;
      const reply: Reply = {
        text: `${product.name} has ${current.length} prices (${formatPrices(current)}). Replace them all with ${formatGHS(p)}, or add ${formatGHS(p)} to the list?`,
        options: [
          { id: `PRICE SET ${product.name} ${p}`, title: 'Replace all' },
          { id: `PRICE ADD ${product.name} ${p}`, title: 'Add to the list' },
        ],
      };
      return reply;
    }
  }

  // --- Set the whole list (several prices, PRICE SET, or a product with 0-1 prices) ---
  await setPrices(product.id, parsed.prices);
  return withList('Prices saved.', product.name, await getPrices(product.id));
};

/** "<what happened>\njollof: small GHS 30 · ...\n<how to sell it>" */
function withList(done: string, name: string, prices: { price: number; label: string | null }[]): string {
  if (!prices.length) return `✅ ${done}\n${name} has no prices now. Set one with: PRICE ${name} 30`;
  const sized = prices.find((p) => p.label);
  const example = prices.length === 1
    ? `sold 3 ${name} (= ${formatGHS(prices[0].price * 3)})`
    : sized
      ? `sold 2 ${sized.label} ${name}`
      : `sold 2 ${name} (I'll ask which price)`;
  return `✅ ${done}\n*${name}*: ${formatPrices(prices)}\n\nTo record a sale: ${example}`;
}

async function listAll(businessId: number): Promise<string> {
  const { rows } = await db.query<{ name: string; price: string; label: string | null }>(
    `SELECT p.name, pp.price, pp.label FROM product_prices pp JOIN products p ON p.id = pp.product_id
     WHERE p.business_id = $1 ORDER BY lower(p.name), pp.price`,
    [businessId]
  );
  if (rows.length === 0) return "You haven't saved any prices yet. Try:\nPRICE jollof 30\nor with sizes: PRICE jollof small 30, medium 40, large 50";
  const byProduct = new Map<string, { price: number; label: string | null }[]>();
  for (const r of rows) {
    if (!byProduct.has(r.name)) byProduct.set(r.name, []);
    byProduct.get(r.name)!.push({ price: parseFloat(r.price), label: r.label });
  }
  return ['*Your prices*', ...[...byProduct].map(([name, prices]) => `• ${name}: ${formatPrices(prices)}`), '', 'To change one, e.g. PRICE jollof large 55'].join('\n');
}
