import { draftItems, draftPhoto, findOpenDraft } from '../db/drafts';
import { contactNumber } from '../web/landing';
import express, { Request, Response, Router } from 'express';
import { db } from '../db/pool';
import { Business } from '../db/businesses';
import { hasPro } from '../billing/plan';
import { maxOnlineOrder, paystackConfigured } from './paystack';
import { CartItem, cartLinkFor, findLink, publicUrl } from './links';
import { messagePage, payPage, shopPage, ShopItem } from './pages';
import { beginCheckout, cartBill, readAlerts, readPayer } from './routes';

// The storefront: <PUBLIC_URL>/s/<slug>, the seller's own page to share in
// their WhatsApp status, Instagram bio or ads. Customers pick quantities, see
// the slip with the service fee, pay, and each item records itself as a sale.

export const shopUrl = (slug: string) => `${publicUrl()}/s/${slug}`;

/** "Mama Akos Kitchen" -> "mama-akos-kitchen" (only letters, digits, dashes). */
export const slugify = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'shop';

/** The seller's shop address, made on first use: their name, or name-2, name-3... if taken. */
export async function ensureSlug(business: Pick<Business, 'id' | 'name' | 'slug'>): Promise<string> {
  if (business.slug) return business.slug;
  const base = slugify(business.name);
  for (let n = 1; ; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    const { rowCount } = await db.query(
      `UPDATE businesses SET slug = $2 WHERE id = $1 AND slug IS NULL AND NOT EXISTS (SELECT 1 FROM businesses WHERE slug = $2)`,
      [business.id, slug]
    );
    if (rowCount) return slug;
    const { rows } = await db.query<{ slug: string | null }>('SELECT slug FROM businesses WHERE id = $1', [business.id]);
    if (rows[0]?.slug) return rows[0].slug; // set meanwhile
  }
}

/** Everything the shop sells, one entry per price. Sold out = stock is tracked and none left. */
export async function shopItems(businessId: number): Promise<(ShopItem & { productId: number })[]> {
  const { rows } = await db.query<{ id: string; product_id: string; name: string; label: string | null; price: string; sold_out: boolean; photo_v: string | null }>(
    `SELECT pp.id, p.id AS product_id, p.name, pp.label, pp.price,
            (p.stock_quantity <= 0 AND EXISTS (SELECT 1 FROM stock_movements m WHERE m.product_id = p.id AND m.voided_at IS NULL)) AS sold_out,
            floor(extract(epoch FROM ph.updated_at))::text AS photo_v
     FROM product_prices pp JOIN products p ON p.id = pp.product_id
     LEFT JOIN product_photos ph ON ph.product_id = p.id
     WHERE p.business_id = $1
     ORDER BY lower(p.name), pp.price`,
    [businessId]
  );
  return rows.map((r) => ({
    key: `q${r.id}`,
    productId: Number(r.product_id),
    name: r.name,
    label: r.label,
    price: parseFloat(r.price),
    soldOut: r.sold_out,
    // ?v= changes when the photo does, so phones never show an old one from their cache.
    photo: r.photo_v ? `/img/${r.product_id}?v=${r.photo_v}` : undefined,
  }));
}

/** Why a shop can't take orders right now, or null when it can. */
export function closedReason(b: Business): string | null {
  if (!paystackConfigured() || !b.paystack_subaccount) return 'This shop isn’t taking online orders yet.';
  if (!hasPro(b) || b.payments_paused) return 'This shop isn’t taking online orders right now.';
  return null;
}

/** The quantities a customer picked: { q12: 2 }, whole numbers 1-99 only. */
export function readQuantities(body: Record<string, unknown>): Record<string, number> {
  const picked: Record<string, number> = {};
  for (const [key, value] of Object.entries(body ?? {})) {
    if (!/^q\d+$/.test(key)) continue;
    const q = Number(String(value).trim());
    if (Number.isInteger(q) && q >= 1 && q <= 99) picked[key] = q;
  }
  return picked;
}

export const shopRouter = Router();
shopRouter.use('/s', express.urlencoded({ extended: false, limit: '10kb' }));

const safe = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response) => {
  fn(req, res).catch((err) => {
    console.error(`Shop page ${req.method} ${req.path} failed:`, err);
    if (!res.headersSent) res.status(500).send(messagePage('Something went wrong', 'Please try again in a minute.'));
  });
};

async function findShop(slug: string): Promise<Business | null> {
  const { rows } = await db.query<Business>('SELECT * FROM businesses WHERE slug = $1', [slug.toLowerCase()]);
  return rows[0] ?? null;
}

const notFound = (res: Response) => res.status(404).send(messagePage('Shop not found', 'Check the link with the seller.'));

/** A product's photo for the shop page (photos are public, like the page itself). */
shopRouter.get('/img/d/:id', safe(async (req, res) => {
  if (!/^\d{1,18}$/.test(req.params.id)) return res.sendStatus(404);
  const photo = await draftPhoto(req.params.id);
  if (!photo || !/^image\/(jpeg|png|webp)$/.test(photo.mime_type)) return res.sendStatus(404);
  res.set({ 'Content-Type': photo.mime_type, 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
  res.send(photo.data);
}));

shopRouter.get('/img/:id', safe(async (req, res) => {
  if (!/^\d{1,18}$/.test(req.params.id)) return res.sendStatus(404);
  const { rows } = await db.query<{ data: Buffer; mime_type: string }>('SELECT data, mime_type FROM product_photos WHERE product_id = $1', [req.params.id]);
  if (!rows[0] || !/^image\/(jpeg|png|webp)$/.test(rows[0].mime_type)) return res.sendStatus(404);
  res.set({ 'Content-Type': rows[0].mime_type, 'Cache-Control': 'public, max-age=604800, immutable', 'X-Content-Type-Options': 'nosniff' });
  res.send(rows[0].data);
}));

shopRouter.get('/s/:slug', safe(async (req, res) => {
  const shop = await findShop(req.params.slug);
  if (!shop) {
    // A ready-made shop waiting for its seller to claim it.
    const draft = await findOpenDraft(req.params.slug);
    if (!draft) return notFound(res);
    const items = await draftItems(draft.id);
    return res.send(
      shopPage({
        shop: draft.name,
        slug: draft.slug,
        items: items.map((i) => ({ key: `d${i.id}`, name: i.name, label: i.label, price: i.price, soldOut: false, photo: i.hasPhoto ? `/img/d/${i.id}` : undefined })),
        preview: { claimUrl: claimLink(draft.slug) },
      })
    );
  }
  const closed = closedReason(shop);
  if (closed) return res.send(messagePage(shop.name, `${closed} Contact the seller directly for now.`));
  res.send(shopPage({ shop: shop.name, slug: shop.slug!, items: await shopItems(shop.id) }));
}));

/** The order in a shop-page form: priced from the shop's own list, never the page. */
async function readOrder(shop: Business, body: Record<string, unknown>) {
  const items = await shopItems(shop.id);
  const picked = readQuantities(body);
  const note = String(body?.note ?? '').trim().replace(/\s+/g, ' ').slice(0, 200) || null;
  const order: CartItem[] = items
    .filter((i) => picked[i.key] && !i.soldOut)
    .map((i) => ({ productId: i.productId, productName: i.name, label: i.label, quantity: picked[i.key], unitPrice: i.price }));
  // Carried through the slip's form so Pay sees the same order.
  const hidden: Record<string, string> = Object.fromEntries(Object.entries(picked).map(([k, q]) => [k, String(q)]));
  if (note) hidden.note = note;
  return { items, picked, note, order, hidden };
}

/** Why an order is too big to pay online, or null. */
function overLimit(order: CartItem[]): string | null {
  const total = order.reduce((s, i) => s + i.quantity * i.unitPrice, 0);
  const max = maxOnlineOrder();
  return total > max
    ? `Online orders can be up to GHS ${max.toLocaleString('en-GH')}. This one is GHS ${total.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}: pick fewer, or contact the seller to pay directly.`
    : null;
}

/** Continue: show the slip with the items, fee and total. Nothing is saved yet. */
shopRouter.post('/s/:slug', safe(async (req, res) => {
  const shop = await findShop(req.params.slug);
  if (!shop) return notFound(res);
  const closed = closedReason(shop);
  if (closed) return res.send(messagePage(shop.name, `${closed} Contact the seller directly for now.`));

  const { items, picked, note, order, hidden } = await readOrder(shop, req.body);
  if (!order.length) {
    return res
      .status(400)
      .send(shopPage({ shop: shop.name, slug: shop.slug!, items, quantities: picked, note: note ?? undefined, error: 'Pick at least one thing to order.' }));
  }
  const tooBig = overLimit(order);
  if (tooBig) return res.status(400).send(shopPage({ shop: shop.name, slug: shop.slug!, items, quantities: picked, note: note ?? undefined, error: tooBig }));
  res.send(payPage({ action: `/s/${shop.slug}/pay`, hidden, bill: cartBill(shop.name, order, note), alerts: { checked: false } }));
}));

/**
 * Pay: the order is saved only now, with who is paying, and the customer goes
 * to Paystack. Still no sale: that is recorded only when Paystack confirms the
 * payment. The same order from the same phone in the last 10 minutes reuses
 * its link and checkout.
 */
shopRouter.post('/s/:slug/pay', safe(async (req, res) => {
  const shop = await findShop(req.params.slug);
  if (!shop) return notFound(res);
  const closed = closedReason(shop);
  if (closed) return res.send(messagePage(shop.name, `${closed} Contact the seller directly for now.`));

  const { items, picked, note, order, hidden } = await readOrder(shop, req.body);
  // Prices or stock changed since Continue: back to the shop page with what they picked.
  if (!order.length) {
    return res.status(400).send(shopPage({ shop: shop.name, slug: shop.slug!, items, quantities: picked, note: note ?? undefined, error: 'Those items are no longer available. Pick again.' }));
  }
  const tooBig = overLimit(order);
  if (tooBig) return res.status(400).send(shopPage({ shop: shop.name, slug: shop.slug!, items, quantities: picked, note: note ?? undefined, error: tooBig }));
  const payer = readPayer(req.body);
  const alerts = readAlerts(req.body);
  const bill = cartBill(shop.name, order, note);
  const again = (error: string) =>
    res.status(400).send(payPage({ action: `/s/${shop.slug}/pay`, hidden, bill, name: payer.name, phone: payer.phoneTyped, email: payer.emailTyped, error, alerts: { checked: alerts } }));
  if (payer.error) return again(payer.error);

  try {
    const link = await findLink(await cartLinkFor(shop.id, order, note, payer.phone!));
    if (link!.status === 'paid') return res.redirect(303, `/p/${link!.code}`);
    res.redirect(303, await beginCheckout(link!, { name: payer.name, phone: payer.phone!, email: payer.email }, false, alerts));
  } catch (err) {
    console.error('Starting a shop-page payment failed:', err);
    again('Paystack didn’t respond. Try again in a minute.');
  }
}));

/**
 * wa.me link that opens the bot with "CLAIM <word>" typed in, or null if the
 * bot's number isn't set. The page's button uses the page address, never the
 * code: the code only travels in our private message.
 */
export function claimLink(word: string): string | null {
  const number = contactNumber('WHATSAPP_BOT_NUMBER');
  return number ? `https://wa.me/${number}?text=${encodeURIComponent(`CLAIM ${word}`)}` : null;
}
