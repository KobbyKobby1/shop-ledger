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
export const devOutbox: { id: number; to: string; reply: Reply }[] = [];
let devSeq = 0;
function toDevOutbox(to: string, reply: Reply) {
  devOutbox.push({ id: ++devSeq, to, reply });
  if (devOutbox.length > 200) devOutbox.shift();
}

const GRAPH = () => `https://graph.facebook.com/${WHATSAPP_API_VERSION}/${WHATSAPP_PHONE_NUMBER_ID}`;
const configured = () => Boolean(WHATSAPP_TOKEN && WHATSAPP_PHONE_NUMBER_ID);

// Give up on Meta after this long (a hung request would hold up the reply).
const TIMEOUT_MS = 15_000;

/** POSTs a message payload to Meta; logs (doesn't throw) on failure or timeout. Returns whether it was accepted. */
async function post(to: string, payload: object): Promise<boolean> {
  try {
    const res = await fetch(`${GRAPH()}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to, ...payload }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) console.error(`WhatsApp send failed (${res.status}): ${await res.text()}`);
    return res.ok;
  } catch (err) {
    console.error('WhatsApp send failed (no answer from Meta):', err);
    return false;
  }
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
}

/**
 * Sends an approved message template: the only way Meta lets the bot start a
 * conversation, or reach an owner more than 24 hours after their last message.
 * `params` fill the body's {{1}}, {{2}}...; `button` is the payload its first
 * quick-reply button sends back when tapped (a command, e.g. REPORT).
 */
export async function sendTemplate(to: string, name: string, params: string[], button?: string): Promise<boolean> {
  if (devMode()) {
    toDevOutbox(to, { text: `(template ${name}) ${params.join(' | ')}`, options: button ? [{ id: button, title: 'Template button' }] : undefined });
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

export const whatsappConfigured = configured;
