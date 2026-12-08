import dotenv from 'dotenv';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Reply } from '../commands/types';
dotenv.config();

const {
  WHATSAPP_TOKEN,
  WHATSAPP_PHONE_NUMBER_ID,
  WHATSAPP_API_VERSION = 'v20.0',
} = process.env;

/**
 * The message payloads for a reply. Interactive bodies are capped at 1024
 * chars by WhatsApp, so a longer reply with options goes as two messages: the
 * text, then a short "What next?" carrying the buttons, so they're never lost.
 */
export function messagesFor(reply: Reply): object[] {
  if (reply.options?.length && reply.text.length > 1024) {
    return [messageContent({ text: reply.text }), messageContent({ text: 'What next?', options: reply.options })];
  }
  return [messageContent(reply)];
}

/**
 * Builds one message payload: plain text, reply buttons (up to 3 options) or a
 * list menu (4-10). Use messagesFor, which splits replies too long for buttons.
 */
export function messageContent(reply: Reply): object {
  const { text, options } = reply;
  if (!options?.length || text.length > 1024) {
    // Plain text is capped at 4096 chars; a long OWED or PRICE list could pass it.
    const body = text.length > 4096 ? `${text.slice(0, 4000)}\n…(list too long, showing the first part)` : text;
    return { type: 'text', text: { body } };
  }
  if (options.length <= 3) {
    return {
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text },
        action: { buttons: options.map((o) => ({ type: 'reply', reply: { id: o.id, title: o.title } })) },
      },
    };
  }
  return {
    type: 'interactive',
    interactive: {
      type: 'list',
      body: { text },
      action: {
        button: 'Menu',
        sections: [
          {
            title: 'Shop Ledger',
            rows: options.slice(0, 10).map((o) => ({ id: o.id, title: o.title, description: o.description })),
          },
        ],
      },
    },
  };
}

/**
 * Simulator mode (DEV_CHAT=on, see src/web/devchat.ts): nothing goes to
 * WhatsApp. Every outgoing message lands here and shows in the browser chat.
 */
export const devMode = () => process.env.DEV_CHAT === 'on' && isLocalSetup();

/**
 * True only on your own computer: not production, and PUBLIC_URL (if set) is
 * localhost, 127.0.0.1 or a .localhost / .test name. The simulator lets
 * anyone type as any shop and stops all WhatsApp sending, so DEV_CHAT=on is
 * ignored anywhere else, even if it was left in a server's settings.
 */
export function isLocalSetup(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.NODE_ENV === 'production') return false;
  if (!env.PUBLIC_URL) return true;
  try {
    const host = new URL(env.PUBLIC_URL).hostname;
    return ['localhost', '127.0.0.1', '[::1]', '::1'].includes(host) || host.endsWith('.localhost') || host.endsWith('.test');
  } catch {
    return false;
  }
}
/** A template as sent: the simulator fills in its approved wording, like the customer's phone does. */
export type DevTemplate = { name: string; params: string[]; url?: string };
export const devOutbox: { id: number; to: string; reply: Reply; image?: { data: Buffer; mimeType: string }; template?: DevTemplate }[] = [];
let devSeq = 0;
function toDevOutbox(to: string, reply: Reply, template?: DevTemplate) {
  const { forward, ...rest } = reply;
  devOutbox.push({ id: ++devSeq, to, reply: rest, template });
  if (forward) devOutbox.push({ id: ++devSeq, to, reply: { text: forward.text }, image: forward.image });
  if (devOutbox.length > 200) devOutbox.shift();
}

const GRAPH = () => `https://graph.facebook.com/${WHATSAPP_API_VERSION}/${WHATSAPP_PHONE_NUMBER_ID}`;
const configured = () => Boolean(WHATSAPP_TOKEN && WHATSAPP_PHONE_NUMBER_ID);

// Give up on Meta after this long (a hung request would hold up the reply).
const TIMEOUT_MS = 15_000;

/** POSTs a message payload to Meta; logs (doesn't throw) on failure or timeout. Returns whether it was accepted. */
/**
 * Sends one message. A failure that may pass (no answer, rate limited, Meta's
 * own 5xx) is saved and retried later (retryWhatsApp), so a payment alert isn't
 * lost to a blip. A rejection that won't change (4xx, e.g. outside the 24h
 * window) is only logged. `queue: false` is the retry itself, which mustn't requeue.
 */
async function post(to: string, payload: object, queue = true): Promise<boolean> {
  let error: string;
  try {
    const res = await fetch(`${GRAPH()}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to, ...payload }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok) return true;
    error = `${res.status}: ${await res.text()}`;
    console.error(`WhatsApp send failed (${error})`);
    if (res.status !== 429 && res.status < 500) return false; // won't succeed on a retry
  } catch (err) {
    error = `no answer from Meta: ${String(err)}`;
    console.error('WhatsApp send failed (no answer from Meta):', err);
  }
  if (queue) {
    const { db } = await import('../db/pool');
    await db
      .query('INSERT INTO whatsapp_retries (to_phone, payload, last_error) VALUES ($1, $2, $3)', [to, JSON.stringify(payload), error.slice(0, 500)])
      .catch((e) => console.error('Could not save the message for a retry:', e));
  }
  return false;
}

// Minutes to wait before each retry; after the last one the message is given up (and logged).
const RETRY_AFTER_MINUTES = [1, 5, 15, 60, 180, 360];

/**
 * Retries messages that failed for a reason that may have passed. Each row is
 * claimed first (next_at pushed ahead), so two servers never send it twice.
 */
export async function retryWhatsApp(): Promise<{ sent: number; gaveUp: number }> {
  if (!configured() || devMode()) return { sent: 0, gaveUp: 0 };
  const { db } = await import('../db/pool');
  const { rows } = await db.query<{ id: string; to_phone: string; payload: object; attempts: number }>(
    `UPDATE whatsapp_retries SET next_at = now() + interval '10 minutes'
     WHERE id IN (SELECT id FROM whatsapp_retries WHERE next_at <= now() ORDER BY id LIMIT 20 FOR UPDATE SKIP LOCKED)
     RETURNING id, to_phone, payload, attempts`
  );
  let sent = 0;
  let gaveUp = 0;
  for (const r of rows) {
    if (await post(r.to_phone, r.payload, false)) {
      await db.query('DELETE FROM whatsapp_retries WHERE id = $1', [r.id]);
      sent++;
    } else if (r.attempts + 1 >= RETRY_AFTER_MINUTES.length) {
      await db.query('DELETE FROM whatsapp_retries WHERE id = $1', [r.id]);
      console.error(`Gave up on a WhatsApp message to ${r.to_phone} after ${r.attempts + 1} tries.`);
      gaveUp++;
    } else {
      await db.query(`UPDATE whatsapp_retries SET attempts = attempts + 1, next_at = now() + make_interval(mins => $2) WHERE id = $1`, [
        r.id,
        RETRY_AFTER_MINUTES[r.attempts + 1],
      ]);
    }
  }
  return { sent, gaveUp };
}

/** Uploads a file to Meta's media store and returns its id, for sending as a document. */
async function uploadMedia(data: Buffer, filename: string, mimeType: string): Promise<string | null> {
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', mimeType);
  form.append('file', new Blob([data], { type: mimeType }), filename);
  let res: Response;
  try {
    res = await fetch(`${GRAPH()}/media`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}` },
      body: form,
      signal: AbortSignal.timeout(TIMEOUT_MS * 2), // files take longer
    });
  } catch (err) {
    console.error('WhatsApp media upload failed (no answer from Meta):', err);
    return null;
  }
  if (!res.ok) {
    console.error(`WhatsApp media upload failed (${res.status}): ${await res.text()}`);
    return null;
  }
  return ((await res.json()) as { id: string }).id;
}

/**
 * Sends a reply via Meta's Cloud API: the text (with any buttons/menu), then
 * any document. Free-form replies like these only work within 24 hours of the
 * owner's last message, which holds for every reply to something they sent.
 */
export async function sendWhatsAppMessage(to: string, reply: string | Reply): Promise<void> {
  const r: Reply = typeof reply === 'string' ? { text: reply } : reply;

  if (devMode()) return toDevOutbox(to, r);
  if (!configured()) {
    console.error('WhatsApp credentials missing — logging message instead of sending:');
    const options = r.options?.map((o) => `[${o.title}]`).join(' ');
    console.log(`[to ${to}]: ${r.text}${options ? `\n${options}` : ''}`);
    if (r.document) {
      const file = path.join(os.tmpdir(), r.document.filename);
      fs.writeFileSync(file, r.document.data);
      console.log(`[to ${to}]: (document) ${file}`);
    }
    return;
  }

  for (const payload of messagesFor(r)) await post(to, payload);
  if (r.document) {
    const id = await uploadMedia(r.document.data, r.document.filename, r.document.mimeType ?? 'application/pdf');
    const sent =
      id !== null &&
      (await post(to, { type: 'document', document: { id, filename: r.document.filename, caption: r.document.caption } }));
    if (!sent) await post(to, { type: 'text', text: { body: "Sorry, the PDF couldn't be sent. Please try again in a minute." } });
  }
  if (r.forward) {
    const f = r.forward;
    const id = f.image ? await uploadMedia(f.image.data, f.image.mimeType === 'image/png' ? 'photo.png' : 'photo.jpg', f.image.mimeType) : null;
    // Without the photo the words still go: they carry the shop link.
    if (!(id && (await post(to, { type: 'image', image: { id, caption: f.text.slice(0, 1024) } })))) {
      await post(to, { type: 'text', text: { body: f.text } });
    }
  }
}

/**
 * Sends an approved message template: the only way Meta lets the bot start a
 * conversation, or reach an owner more than 24 hours after their last message.
 * `params` fill the body's {{1}}, {{2}}...; `button` is the payload its first
 * quick-reply button sends back when tapped (a command, e.g. REPORT).
 */
export async function sendTemplate(to: string, name: string, params: string[], button?: string): Promise<boolean> {
  if (devMode()) {
    toDevOutbox(to, { text: `(template ${name}) ${params.join(' | ')}`, options: button ? [{ id: button, title: 'Template button' }] : undefined }, { name, params });
    return true;
  }
  return post(to, {
    type: 'template',
    template: {
      name,
      language: { code: process.env.WHATSAPP_TEMPLATE_LANG ?? process.env.WHATSAPP_SUMMARY_TEMPLATE_LANG ?? 'en' },
      components: [
        // Meta rejects template values with newlines, tabs or long runs of spaces.
        { type: 'body', parameters: params.map((text) => ({ type: 'text', text: text.replace(/\s+/g, ' ').trim().slice(0, 900) })) },
        ...(button ? [{ type: 'button', sub_type: 'quick_reply', index: '0', parameters: [{ type: 'payload', payload: button }] }] : []),
      ],
    },
  });
}

/**
 * Sends a new-stock alert (CUSTOMER_TEMPLATES.newStock) to one customer:
 * `params` fill the body, `slug` completes the shop-page button's address,
 * and `stopPayload` comes back if they tap "Stop these messages".
 */
export async function sendAlertTemplate(to: string, name: string, params: string[], slug: string, stopPayload: string): Promise<boolean> {
  if (devMode()) {
    toDevOutbox(to, { text: `(template ${name}) ${params.join(' | ')}`, options: [{ id: stopPayload, title: 'Stop these messages' }] }, { name, params, url: `/s/${slug}` });
    return true;
  }
  return post(to, {
    type: 'template',
    template: {
      name,
      language: { code: process.env.WHATSAPP_TEMPLATE_LANG ?? 'en' },
      components: [
        { type: 'body', parameters: params.map((text) => ({ type: 'text', text: text.replace(/\s+/g, ' ').trim().slice(0, 900) })) },
        { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: slug }] },
        { type: 'button', sub_type: 'quick_reply', index: '1', parameters: [{ type: 'payload', payload: stopPayload }] },
      ],
    },
  }, false);
}

/** Largest photo kept for a product (WhatsApp sends compressed JPEGs, usually well under this). */
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

/**
 * Downloads a photo someone sent the bot: Meta gives a short-lived address
 * for the media id, fetched with the same token. Null if it fails, isn't an
 * image, or is too big.
 */
export async function downloadMedia(mediaId: string): Promise<{ data: Buffer; mimeType: string } | null> {
  if (!configured()) return null;
  try {
    const meta = await fetch(`https://graph.facebook.com/${WHATSAPP_API_VERSION}/${encodeURIComponent(mediaId)}`, {
      headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!meta.ok) throw new Error(`media lookup ${meta.status}`);
    const info = (await meta.json()) as { url?: string; mime_type?: string; file_size?: number };
    if (!info.url || !info.mime_type?.startsWith('image/') || (info.file_size ?? 0) > MAX_PHOTO_BYTES) return null;
    const file = await fetch(info.url, { headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}` }, signal: AbortSignal.timeout(TIMEOUT_MS * 2) });
    if (!file.ok) throw new Error(`media download ${file.status}`);
    const data = Buffer.from(await file.arrayBuffer());
    return data.length && data.length <= MAX_PHOTO_BYTES ? { data, mimeType: info.mime_type } : null;
  } catch (err) {
    console.error('Downloading a photo from WhatsApp failed:', err);
    return null;
  }
}

export const whatsappConfigured = configured;
