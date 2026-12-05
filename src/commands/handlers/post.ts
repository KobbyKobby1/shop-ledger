import { db } from '../../db/pool';
import { findProductByName, similarProductName } from '../../db/products';
import { paystackConfigured } from '../../payments/paystack';
import { ensureSlug, shopItems, shopUrl } from '../../payments/shop';
import { unquote } from '../parser';
import { CommandHandler } from '../types';

type Item = { productId: number; name: string; label: string | null; price: number; soldOut: boolean };

/** GHS 300, or GHS 12.50: no ".00" in a caption. */
const ghs = (n: number) =>
  `GHS ${n.toLocaleString('en-GH', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;

/** Most products a caption lists; the shop page has the rest. */
export const POST_MAX_PRODUCTS = 8;

/** A caption for everything in stock: one line per product, then the link. */
export function shopCaption(shop: string, items: Item[], url: string): string {
  const products = new Map<string, Item[]>();
  for (const i of items.filter((i) => !i.soldOut)) products.set(i.name, [...(products.get(i.name) ?? []), i]);
  const names = [...products.keys()];
  const lines = names.slice(0, POST_MAX_PRODUCTS).map((n) => {
    const prices = products.get(n)!.map((i) => i.price);
    const low = Math.min(...prices);
    return `• ${n}, ${prices.length > 1 && Math.max(...prices) !== low ? 'from ' : ''}${ghs(low)}`;
  });
  const more = names.length - POST_MAX_PRODUCTS;
  if (more > 0) lines.push(`• and ${more} more on the page`);
  return [`Available now at ${shop}`, '', ...lines, '', `Order and pay with MoMo or card: ${url}`].join('\n');
}

/** A caption for one product: each size and price, then the link. */
export function productCaption(shop: string, items: Item[], url: string): string {
  const open = items.filter((i) => !i.soldOut);
  const head = `*${open[0].name}* at ${shop}`;
  const prices =
    open.length === 1 && !open[0].label
      ? [ghs(open[0].price)]
      : open.map((i) => `${i.label ? `${i.label[0].toUpperCase()}${i.label.slice(1)}, ` : ''}${ghs(i.price)}`);
  return [head, ...prices, '', `Order and pay with MoMo or card: ${url}`].join('\n');
}

/**
 * POST           -> a caption for everything in stock, with the shop link
 * POST <product> -> a caption for one product (sent on its photo, if it has one)
 *
 * The caption comes as its own plain message so the owner can forward it to
 * their WhatsApp status, or copy it to Instagram or a group. Every caption
 * carries the shop link, so orders from it are paid and recorded there.
 */
export const handlePost: CommandHandler = async (business, rest) => {
  if (!paystackConfigured()) return 'Posts link to your shop page, and online orders aren’t set up yet (the Paystack key is missing).';
  if (!business.paystack_subaccount) {
    return `Posts link to your shop page, so first tell me where to pay you, e.g.
PAYOUT MTN 0551234567`;
  }
  const items = await shopItems(business.id);
  if (!items.length) return 'There’s nothing to post yet: your shop page shows the things you have a price for. Add some, e.g.\nPRICE sneakers 300';
  const url = shopUrl(await ensureSlug(business));
  const tip = 'Here’s your post. Hold it and tap Forward to put it on your status, or copy it to Instagram or a group.';

  const { name, exact } = unquote(rest.trim());
  if (!name) {
    if (items.every((i) => i.soldOut)) return 'Everything is sold out right now, so there’s nothing to post. Add some first, e.g.\nSTOCK ADD 10 sneakers';
    return { text: tip, forward: { text: shopCaption(business.name, items, url) } };
  }

  // Exact name, a close spelling ("sneaker"), or the one product whose name has the word ("kente").
  const byWord = () => {
    const hits = [...new Set(items.filter((i) => i.name.toLowerCase().split(/\s+/).includes(name.toLowerCase())).map((i) => i.name))];
    return hits.length === 1 ? findProductByName(business.id, hits[0]) : null;
  };
  const product =
    (await findProductByName(business.id, name)) ??
    (exact ? null : (await similarProductName(business.id, name).then((m) => (m ? findProductByName(business.id, m) : null))) ?? (await byWord()));
  const own = product ? items.filter((i) => i.productId === Number(product.id)) : [];
  if (!product) return `You don't have a product called "${name}". Send POST on its own for everything in stock.`;
  if (!own.length) return `${product.name} has no price yet, so it isn't on your shop page. Add one, e.g.\nPRICE ${product.name} 300`;
  if (own.every((i) => i.soldOut)) return `${product.name} is sold out. Add some first, e.g.\nSTOCK ADD 10 ${product.name}`;

  const { rows } = await db.query<{ data: Buffer; mime_type: string }>('SELECT data, mime_type FROM product_photos WHERE product_id = $1', [product.id]);
  const caption = productCaption(business.name, own, url);
  return {
    text: rows[0] ? tip : `${tip}\n\nTip: send a photo with "${product.name}" as the caption and your posts for it come with the picture.`,
    forward: { text: caption, image: rows[0] ? { data: rows[0].data, mimeType: rows[0].mime_type } : undefined },
  };
};
