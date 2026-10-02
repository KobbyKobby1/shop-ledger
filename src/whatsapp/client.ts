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
 * Builds the message payload for a reply: plain text, reply buttons (up to 3
 * options) or a list menu (4-10). Interactive bodies are capped at 1024 chars
 * by WhatsApp, so longer replies fall back to plain text without options.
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

const GRAPH = () => `https://graph.facebook.com/${WHATSAPP_API_VERSION}/${WHATSAPP_PHONE_NUMBER_ID}`;
const configured = () => Boolean(WHATSAPP_TOKEN && WHATSAPP_PHONE_NUMBER_ID);

/** POSTs a message payload to Meta; logs (doesn't throw) on failure. Returns whether it was accepted. */
async function post(to: string, payload: object): Promise<boolean> {
  const res = await fetch(`${GRAPH()}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, ...payload }),
  });
  if (!res.ok) console.error(`WhatsApp send failed (${res.status}): ${await res.text()}`);
  return res.ok;
}

/** Uploads a file to Meta's media store and returns its id, for sending as a document. */
async function uploadMedia(data: Buffer, filename: string, mimeType: string): Promise<string | null> {
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', mimeType);
  form.append('file', new Blob([data], { type: mimeType }), filename);
  const res = await fetch(`${GRAPH()}/media`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}` },
    body: form,
  });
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

  await post(to, messageContent(r));
  if (r.document) {
    const id = await uploadMedia(r.document.data, r.document.filename, 'application/pdf');
    const sent =
      id !== null &&
      (await post(to, { type: 'document', document: { id, filename: r.document.filename, caption: r.document.caption } }));
    if (!sent) await post(to, { type: 'text', text: { body: "Sorry, the PDF couldn't be sent. Please try again in a minute." } });
  }
}

/**
 * Starts a conversation the owner didn't start (automatic summaries). Meta only
 * allows this with an approved message template, set in WHATSAPP_SUMMARY_TEMPLATE
 * (see README). Its {{1}} is filled with `label` and its quick-reply button sends
 * `buttonCommand` back when tapped, so the full report arrives as a normal reply.
 * Without a template configured, falls back to plain text, which Meta only
 * delivers within 24 hours of the owner's last message.
 */
export async function sendSummaryNotice(to: string, label: string, buttonCommand: string, fallback: Reply): Promise<void> {
  const template = process.env.WHATSAPP_SUMMARY_TEMPLATE;
  if (!configured() || !template) {
    if (configured()) console.warn('WHATSAPP_SUMMARY_TEMPLATE not set — sending summary as plain text (24h window only).');
    return sendWhatsAppMessage(to, fallback);
  }
  await post(to, {
    type: 'template',
    template: {
      name: template,
      language: { code: process.env.WHATSAPP_SUMMARY_TEMPLATE_LANG ?? 'en' },
      components: [
        { type: 'body', parameters: [{ type: 'text', text: label }] },
        { type: 'button', sub_type: 'quick_reply', index: '0', parameters: [{ type: 'payload', payload: buttonCommand }] },
      ],
    },
  });
}
