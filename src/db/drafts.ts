import crypto from 'crypto';
import { db } from './pool';
import { createBusiness } from './businesses';
import { findOrCreateProduct, setPrices } from './products';
import { slugify } from '../payments/shop';
import { internationalPhone } from '../commands/parser';

export interface DraftInput {
  name: string;
  slug?: string;
  source?: string;
  contact?: string;
  items: { name: string; label?: string | null; price: number; photo?: { data: Buffer; mimeType: string } }[];
}

export interface Draft {
  id: number;
  code: string;
  slug: string;
  name: string;
  contact: string | null; // the seller's WhatsApp number (233...), when we know it
  claimed_by: number | null;
}

const COLS = 'id, code, slug, name, contact, claimed_by';

/**
 * Wrong codes: one number gets 5 tries; the draft itself locks after 20 from
 * anyone, so guessing from many numbers fails too, while one stranger can't
 * lock the real seller out.
 */
export const TRIES_PER_NUMBER = 5;
export const MAX_WRONG_CODES = 20;

export interface DraftItem {
  id: number;
  name: string;
  label: string | null;
  price: number;
  hasPhoto: boolean;
}

/** Claim codes: 6 letters and digits that can't be misread (no 0/O, 1/I/L). */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const claimCode = () => Array.from(crypto.randomBytes(6), (b) => ALPHABET[b % ALPHABET.length]).join('');

/** A slug no shop and no other draft has: ama-styles, then ama-styles-2... */
async function freeSlug(wanted: string): Promise<string> {
  const base = slugify(wanted) || 'shop';
  for (let n = 1; ; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    const { rows } = await db.query(
      'SELECT 1 FROM businesses WHERE slug = $1 UNION ALL SELECT 1 FROM shop_drafts WHERE slug = $1',
      [slug]
    );
    if (!rows.length) return slug;
  }
}

export async function createDraft(input: DraftInput): Promise<Draft> {
  const slug = await freeSlug(input.slug || input.name);
  const { rows } = await db.query<Draft>(
    `INSERT INTO shop_drafts (code, slug, name, source, contact) VALUES ($1, $2, $3, $4, $5)
     RETURNING ${COLS}`,
    [claimCode(), slug, input.name.trim(), input.source ?? null, input.contact ? internationalPhone(input.contact) ?? null : null]
  );
  for (const i of input.items) {
    await db.query(
      'INSERT INTO shop_draft_items (draft_id, name, label, price, photo, photo_type) VALUES ($1, $2, $3, $4, $5, $6)',
      [rows[0].id, i.name.trim(), i.label?.trim() || null, i.price, i.photo?.data ?? null, i.photo?.mimeType ?? null]
    );
  }
  return rows[0];
}

/** A draft still waiting to be claimed, by its page address. */
export async function findOpenDraft(slug: string): Promise<Draft | null> {
  const { rows } = await db.query<Draft>(
    `SELECT ${COLS} FROM shop_drafts WHERE slug = $1 AND claimed_at IS NULL`,
    [slug]
  );
  return rows[0] ?? null;
}

export async function draftItems(draftId: number): Promise<DraftItem[]> {
  const { rows } = await db.query<{ id: string; name: string; label: string | null; price: string; has_photo: boolean }>(
    'SELECT id, name, label, price, photo IS NOT NULL AS has_photo FROM shop_draft_items WHERE draft_id = $1 ORDER BY name, price, id',
    [draftId]
  );
  return rows.map((r) => ({ id: Number(r.id), name: r.name, label: r.label, price: Number(r.price), hasPhoto: r.has_photo }));
}

export async function draftPhoto(itemId: string): Promise<{ data: Buffer; mime_type: string } | null> {
  const { rows } = await db.query<{ data: Buffer; mime_type: string }>(
    `SELECT i.photo AS data, i.photo_type AS mime_type FROM shop_draft_items i JOIN shop_drafts d ON d.id = i.draft_id
     WHERE i.id = $1 AND i.photo IS NOT NULL AND d.claimed_at IS NULL`,
    [itemId]
  );
  return rows[0] ?? null;
}

/** An open draft that a claim names, by its page address or its code; locked ones too. */
export async function findDraftToClaim(slugOrCode: string): Promise<(Draft & { locked: boolean; claimed: boolean }) | null> {
  const word = slugOrCode.trim();
  const { rows } = await db.query<Draft & { locked: boolean; claimed: boolean }>(
    `SELECT ${COLS}, locked_at IS NOT NULL AS locked, claimed_at IS NOT NULL AS claimed FROM shop_drafts
     WHERE slug = lower($1) OR code = upper($1) ORDER BY claimed_at IS NULL DESC, id DESC LIMIT 1`,
    [word]
  );
  return rows[0] ?? null;
}

/** The open draft made for this number, if we had their number. */
export async function draftForContact(phone: string): Promise<Draft | null> {
  const { rows } = await db.query<Draft>(
    `SELECT ${COLS} FROM shop_drafts WHERE contact = $1 AND claimed_at IS NULL AND locked_at IS NULL ORDER BY id DESC LIMIT 1`,
    [phone]
  );
  return rows[0] ?? null;
}

/** Counts a wrong code against the draft; true when that locked it. */
export async function wrongCode(draftId: number): Promise<boolean> {
  const { rows } = await db.query<{ wrong_codes: number }>(
    `UPDATE shop_drafts SET wrong_codes = wrong_codes + 1,
       locked_at = CASE WHEN wrong_codes + 1 >= $2 THEN now() ELSE locked_at END
     WHERE id = $1 RETURNING wrong_codes`,
    [draftId, MAX_WRONG_CODES]
  );
  return (rows[0]?.wrong_codes ?? MAX_WRONG_CODES) >= MAX_WRONG_CODES;
}

export type ClaimResult =
  | { ok: true; businessName: string; slug: string; products: number }
  | { ok: false; reason: 'gone' | 'has-shop'; shop?: string };

/**
 * The seller's number takes the draft: a new shop with the draft's name, page
 * address, products, prices and photos. Who may claim is checked by the
 * caller. Run inside the command's transaction, so a half-made shop is never
 * left behind; the lock stops two numbers claiming one draft at once.
 */
export async function claimDraft(phone: string, draftId: number): Promise<ClaimResult> {
  const { rows: own } = await db.query<{ name: string }>('SELECT name FROM businesses WHERE owner_whatsapp_number = $1', [phone]);
  if (own[0]) return { ok: false, reason: 'has-shop', shop: own[0].name };
  const { rows } = await db.query<Draft>(
    `SELECT ${COLS} FROM shop_drafts WHERE id = $1 AND claimed_at IS NULL AND locked_at IS NULL FOR UPDATE`,
    [draftId]
  );
  const draft = rows[0];
  if (!draft) return { ok: false, reason: 'gone' };
  const business = await createBusiness(phone, draft.name);
  await db.query('UPDATE businesses SET slug = $2 WHERE id = $1', [business.id, draft.slug]);
  const { rows: items } = await db.query<{ name: string; label: string | null; price: string; photo: Buffer | null; photo_type: string | null }>(
    'SELECT name, label, price, photo, photo_type FROM shop_draft_items WHERE draft_id = $1 ORDER BY id',
    [draft.id]
  );
  const byName = new Map<string, typeof items>();
  for (const i of items) byName.set(i.name, [...(byName.get(i.name) ?? []), i]);
  for (const [name, list] of byName) {
    const product = await findOrCreateProduct(business.id, name);
    await setPrices(Number(product.id), list.map((i) => ({ price: Number(i.price), label: i.label ?? undefined })));
    const photo = list.find((i) => i.photo);
    if (photo?.photo && photo.photo_type) {
      await db.query(
        `INSERT INTO product_photos (product_id, data, mime_type) VALUES ($1, $2, $3)
         ON CONFLICT (product_id) DO UPDATE SET data = EXCLUDED.data, mime_type = EXCLUDED.mime_type, updated_at = now()`,
        [product.id, photo.photo, photo.photo_type]
      );
    }
  }
  await db.query('UPDATE shop_drafts SET claimed_by = $2, claimed_at = now() WHERE id = $1', [draft.id, business.id]);
  return { ok: true, businessName: business.name, slug: draft.slug, products: byName.size };
}
