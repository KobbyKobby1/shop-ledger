import { db } from '../db/pool';
import type { Reply } from '../commands/types';
import { devMode, sendTemplate, sendWhatsAppMessage, whatsappConfigured } from './client';

/**
 * The message templates the bot uses to reach owners outside WhatsApp's 24h
 * window. Each needs Meta's approval once (npm run templates submits them, see
 * README); its name goes in the env var. `button` is the quick-reply payload
 * sent back when tapped, unless the caller passes its own.
 */
export const TEMPLATES = {
  summary: {
    env: 'WHATSAPP_SUMMARY_TEMPLATE',
    name: 'summary_ready',
    body: 'Your {{1}} is ready. Tap below to see it.',
    example: ['daily summary for 2 Oct 2026'],
    buttonText: 'View summary',
    button: 'REPORT',
  },
  payment: {
    env: 'WHATSAPP_PAYMENT_TEMPLATE',
    name: 'payment_received',
    body: 'Payment received: {{1}} paid {{2}} for {{3}}. It is already recorded in your Shop Ledger.',
    example: ['Ama Mensah', 'GHS 100.00', '2 × jollof (large)'],
    buttonText: "Today's report",
    button: 'REPORT',
  },
  plan: {
    env: 'WHATSAPP_PLAN_TEMPLATE',
    name: 'plan_update',
    body: 'Shop Ledger plan update: your plan is {{1}}. Tap below to see your plan or renew it.',
    example: ['ending on 24 Oct 2026'],
    buttonText: 'My plan',
    button: 'PLAN',
  },
  promise: {
    env: 'WHATSAPP_PROMISE_TEMPLATE',
    name: 'promise_due',
    body: 'Payment promise: {{1}} said they would pay you {{2}} {{3}}. Tap below to send them a friendly reminder.',
    example: ['Kwame', 'GHS 60.00', 'by Friday 29 Nov'],
    buttonText: 'Send a reminder',
    button: 'OWED',
  },
} as const;

export type TemplateKind = keyof typeof TEMPLATES;

/**
 * Templates sent to a shop's customers rather than its owner. New-stock
 * alerts (NEW) are marketing, so Meta charges more for them and only allows
 * them to people who asked: see stock_alert_subscribers. The URL button opens
 * the shop page (its slug fills {{1}} in the address); the quick reply lets
 * the customer stop alerts from that shop in one tap.
 * Meta rejects a body that starts or ends with a {{variable}}.
 */
export const CUSTOMER_TEMPLATES = {
  newStock: {
    env: 'WHATSAPP_NEW_STOCK_TEMPLATE',
    name: 'new_stock',
    category: 'MARKETING',
    body: 'New from {{1}}: {{2}}. Tap below to see it and order.',
    example: ['Ama Styles', 'black sneakers, sizes 40 to 45'],
    urlButtonText: 'See it and order',
    urlExample: 'ama-styles',
    stopButtonText: 'Stop these messages',
  },
} as const;

/** Meta allows free-form messages for 24h after the owner's last message; keep a margin. */
const WINDOW_HOURS = 23;

/** Remembers that the owner just messaged, which opens the 24h window. */
export async function touchOwner(phone: string): Promise<void> {
  await db.query('UPDATE businesses SET last_message_at = now() WHERE owner_whatsapp_number = $1', [phone]);
}

/**
 * Something the owner didn't ask for (a payment came in, a summary, a plan
 * reminder). Inside the 24h window it goes as a normal message, which is free
 * and can carry the whole text; outside it, as the approved template, whose
 * button brings the details. Without the template set, plain text is tried
 * anyway (Meta only delivers it inside the window).
 */
export async function notifyOwner(
  phone: string,
  message: Reply,
  template: { kind: TemplateKind; params: string[]; button?: string }
): Promise<void> {
  const { rows } = await db.query<{ recent: boolean }>(
    `SELECT last_message_at > now() - make_interval(hours => $2) AS recent FROM businesses WHERE owner_whatsapp_number = $1`,
    [phone, WINDOW_HOURS]
  );
  const t = TEMPLATES[template.kind];
  const name = process.env[t.env];
  if (rows[0]?.recent || !name || (!whatsappConfigured() && !devMode())) {
    if (!rows[0]?.recent && !name && whatsappConfigured()) console.warn(`${t.env} not set — sending as plain text (24h window only).`);
    return sendWhatsAppMessage(phone, message);
  }
  await sendTemplate(phone, name, template.params, template.button ?? t.button);
}
