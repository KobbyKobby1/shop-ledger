/**
 * Makes a ready-made shop for outreach from a JSON file:
 *   npm run draft -- drafts/ama-styles.json
 *
 * {
 *   "name": "Ama Styles",
 *   "source": "instagram.com/amastyles",
 *   "contact": "0241234567",
 *   "items": [
 *     { "name": "Sneakers", "label": "size 40-42", "price": 300, "photo": "drafts/photos/sneakers.jpg" },
 *     { "name": "Kente tote bag", "price": 150, "photo": "https://..." }
 *   ]
 * }
 *
 * Photos are a file next to the JSON or an https address (JPEG, PNG or WebP,
 * 2 MB at most). Prints the page link and a message to send the seller.
 */
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
dotenv.config();
import { createDraft, DraftInput } from './drafts';
import { pool } from './pool';
import { claimLink } from '../payments/shop';
import { publicUrl } from '../payments/links';

const MAX_PHOTO = 2 * 1024 * 1024;
const TYPES: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

async function loadPhoto(ref: string, baseDir: string): Promise<{ data: Buffer; mimeType: string }> {
  let data: Buffer;
  let mimeType: string | undefined;
  if (/^https:\/\//.test(ref)) {
    const res = await fetch(ref, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`photo ${ref}: HTTP ${res.status}`);
    mimeType = res.headers.get('content-type')?.split(';')[0];
    data = Buffer.from(await res.arrayBuffer());
  } else {
    const file = path.resolve(baseDir, ref);
    data = fs.readFileSync(file);
    mimeType = TYPES[path.extname(file).toLowerCase()];
  }
  if (!mimeType || !Object.values(TYPES).includes(mimeType)) throw new Error(`photo ${ref}: only JPEG, PNG or WebP`);
  if (data.length > MAX_PHOTO) throw new Error(`photo ${ref}: bigger than 2 MB, resize it first`);
  return { data, mimeType };
}

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error('Usage: npm run draft -- drafts/shop.json');
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!raw.name || !Array.isArray(raw.items) || !raw.items.length) throw new Error('The file needs a "name" and at least one item.');
  const input: DraftInput = { name: String(raw.name), slug: raw.slug, source: raw.source, contact: raw.contact, items: [] };
  for (const i of raw.items) {
    const price = Number(i.price);
    if (!i.name || !(price > 0)) throw new Error(`Item ${JSON.stringify(i)} needs a name and a price above 0.`);
    input.items.push({ name: String(i.name), label: i.label ?? null, price, photo: i.photo ? await loadPhoto(String(i.photo), path.dirname(file)) : undefined });
  }
  const draft = await createDraft(input);
  const page = `${publicUrl()}/s/${draft.slug}`;
  const claim = claimLink(draft.slug) ?? `(set WHATSAPP_BOT_NUMBER to get a claim link)`;
  const locked = draft.contact
    ? `Only ${draft.contact} can claim it: a message from that number is all it takes, no code.`
    : `Claiming needs the code ${draft.code}. Send it only in your private message (Instagram DM), never in a public post.`;
  console.log(`\nMade: ${draft.name}\nPage:  ${page}\nClaim: ${claim}\n${locked}\n`);
  console.log('Message to send them:\n');
  console.log(
    [
      `Hi ${draft.name}, I put your products on a shop page so your customers can order and pay you by MoMo or card in a few taps:`,
      page,
      '',
      `It's free to try, and it's yours if you want it. Tap "Claim this shop" on the page${draft.contact ? '.' : `, and when it asks, send this code: ${draft.code}`}`,
      '',
      'If you’d rather I took it down, just say so.',
      '',
      'Leroy Omaboe, Shop Ledger',
    ].join('\n')
  );
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
