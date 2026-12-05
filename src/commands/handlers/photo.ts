import { Business } from '../../db/businesses';
import { db } from '../../db/pool';
import { findProductByName, similarProductName } from '../../db/products';
import { downloadMedia } from '../../whatsapp/client';
import { unquote } from '../parser';
import { CommandHandler, Reply } from '../types';

/** The product a caption names: exactly, or a close spelling of one ("sneaker" -> Sneakers). */
async function productFor(businessId: number, caption: string) {
  const { name, exact } = unquote(caption.replace(/^photo\s*:?\s*/i, '').trim());
  if (!name) return { name, product: null };
  const product = (await findProductByName(businessId, name)) ?? (exact ? null : await similarProductName(businessId, name).then((m) => (m ? findProductByName(businessId, m) : null)));
  return { name, product };
}

/**
 * A photo the owner sent, with the product's name as its caption. It replaces
 * that product's photo on the shop page.
 */
export async function handlePhotoMessage(business: Business, mediaId: string, caption: string): Promise<string | Reply> {
  if (!caption.trim()) {
    return 'Nice photo! To put it on your shop page, send it again with the product’s name as the caption, e.g. sneakers';
  }
  const { name, product } = await productFor(business.id, caption);
  if (!product) {
    return `You don't have a product called "${name}" yet. Set its price first, e.g.\nPRICE ${name} 300\nthen send the photo again with "${name}" as the caption.`;
  }
  const photo = await downloadMedia(mediaId);
  if (!photo) return "Sorry, I couldn't save that photo. Please send it again (as a photo, not a document).";
  await db.query(
    `INSERT INTO product_photos (product_id, data, mime_type) VALUES ($1, $2, $3)
     ON CONFLICT (product_id) DO UPDATE SET data = EXCLUDED.data, mime_type = EXCLUDED.mime_type, updated_at = now()`,
    [product.id, photo.data, photo.mimeType]
  );
  return {
    text: `📸 Photo saved for *${product.name}*. It now shows on your shop page.`,
    options: [{ id: 'SHOP', title: 'My shop page' }],
  };
}

/**
 * PHOTO                 -> how to add photos
 * PHOTO REMOVE <product> -> takes a product's photo off the shop page
 */
export const handlePhoto: CommandHandler = async (business, rest) => {
  const m = rest.match(/^(?:remove|delete)\s+(.+)$/i);
  if (m) {
    const { name, product } = await productFor(business.id, m[1]);
    if (!product) return `You don't have a product called "${name}".`;
    const { rowCount } = await db.query('DELETE FROM product_photos WHERE product_id = $1', [product.id]);
    return rowCount ? `Removed the photo of ${product.name} from your shop page.` : `${product.name} has no photo.`;
  }
  return 'To add a photo to your shop page, send the photo here with the product’s name as the caption, e.g. sneakers\n\nA new photo replaces the old one. PHOTO REMOVE sneakers takes it off.';
};
