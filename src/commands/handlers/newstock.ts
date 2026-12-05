import crypto from 'crypto';
import { db } from '../../db/pool';
import {
  activeSubscribers,
  ALERT_COOLDOWN_HOURS,
  cleanAlertText,
  finishAlert,
  nextAlertAllowedAt,
  startAlert,
} from '../../db/alerts';
import { ensureSlug } from '../../payments/shop';
import { paystackConfigured } from '../../payments/paystack';
import { CUSTOMER_TEMPLATES } from '../../whatsapp/notify';
import { devMode, sendAlertTemplate } from '../../whatsapp/client';
import { TIMEZONE } from '../dates';
import { CommandHandler } from '../types';

/** How long the preview's Send button works. */
const CONFIRM_MINUTES = 30;
const template = () => process.env[CUSTOMER_TEMPLATES.newStock.env] ?? (devMode() ? CUSTOMER_TEMPLATES.newStock.name : undefined);

/** The alert exactly as customers will read it. */
export const alertPreview = (shop: string, text: string) =>
  `New from ${shop}: ${text.replace(/[.!]+$/, '')}. Tap below to see it and order.`;

const at = (d: Date) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, weekday: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).format(d);

/**
 * NEW <what's new>  -> shows who it will reach and exactly what they'll get,
 *                      with [Send to N customers] / [Cancel]
 * NEW SEND <code>   -> the button: sends it
 * NEW CANCEL        -> the other button
 *
 * Only customers who ticked "send me new stock" when they paid get it (see
 * stock_alert_subscribers), each as an approved WhatsApp template with a
 * button to the shop page, so orders from it pay through the shop page and
 * record themselves. One alert a day per shop.
 */
export const handleNewStock: CommandHandler = async (business, rest) => {
  const phone = business.owner_whatsapp_number;
  const words = rest.trim().split(/\s+/);
  const action = words[0]?.toUpperCase();

  if (action === 'CANCEL' && words.length === 1) {
    await db.query(`DELETE FROM conversation_state WHERE phone = $1 AND kind = 'stock_alert'`, [phone]);
    return 'Cancelled. Nothing was sent.';
  }

  // Needs the shop page set up: the alert's button opens it.
  if (!paystackConfigured()) return 'New-stock alerts need online orders, which aren’t set up yet (the Paystack key is missing).';
  const { rows: pay } = await db.query<{ paystack_subaccount: string | null }>('SELECT paystack_subaccount FROM businesses WHERE id = $1', [business.id]);
  if (!pay[0]?.paystack_subaccount) {
    return `Each alert has a button to your shop page, so first tell me where to pay you, e.g.
PAYOUT MTN 0551234567`;
  }
  if (!template()) return 'New-stock alerts aren’t switched on yet. Send SUPPORT if you’d like them.';

  if (action === 'SEND' && words.length === 2) {
    const { rows } = await db.query<{ ref_id: string }>(
      `DELETE FROM conversation_state WHERE phone = $1 AND kind = 'stock_alert' AND expires_at > now() AND ref_id LIKE $2 RETURNING ref_id`,
      [phone, `${words[1]}|%`]
    );
    if (!rows.length) return 'That alert has expired or was already sent. Send NEW and what’s new to start again.';
    return sendAlert(business, rows[0].ref_id.slice(rows[0].ref_id.indexOf('|') + 1));
  }

  const text = cleanAlertText(rest);
  const subscribers = await activeSubscribers(business.id);
  if (!text) {
    return [
      'Tell customers who asked for your news about something new, e.g.',
      'NEW black sneakers, sizes 40 to 45',
      '',
      subscribers.length
        ? `It goes to ${subscribers.length} ${subscribers.length === 1 ? 'customer' : 'customers'}, with a button to your shop page.`
        : 'No customers have asked yet. When people pay through your links or shop page, they can tick “send me new stock”.',
    ].join('\n');
  }
  if (!subscribers.length) {
    return {
      text: 'No customers have asked for your news yet.\n\nWhen people pay through your payment links or shop page, they can tick “send me new stock”. Share your shop page to get your first orders.',
      options: [{ id: 'SHOP', title: 'My shop page' }],
    };
  }
  const next = await nextAlertAllowedAt(business.id);
  if (next) return `You can send one alert every ${ALERT_COOLDOWN_HOURS} hours, so customers keep wanting them. Your next one can go from ${at(next)}.`;

  const code = crypto.randomBytes(4).toString('hex');
  await db.query(
    `INSERT INTO conversation_state (phone, kind, ref_id, expires_at) VALUES ($1, 'stock_alert', $2, now() + make_interval(mins => $3))
     ON CONFLICT (phone) DO UPDATE SET kind = EXCLUDED.kind, ref_id = EXCLUDED.ref_id, expires_at = EXCLUDED.expires_at`,
    [phone, `${code}|${text}`, CONFIRM_MINUTES]
  );
  const n = subscribers.length;
  return {
    text: [
      `This goes to *${n} ${n === 1 ? 'customer' : 'customers'}* who asked for your news:`,
      '',
      `“${alertPreview(business.name, text)}”`,
      '[See it and order]  [Stop these messages]',
      '',
      `One alert a day. Tap Send within ${CONFIRM_MINUTES} minutes.`,
    ].join('\n'),
    options: [
      { id: `NEW SEND ${code}`, title: `Send to ${n}`.slice(0, 20) },
      { id: 'NEW CANCEL', title: 'Cancel' },
    ],
  };
};

async function sendAlert(business: Parameters<CommandHandler>[0], text: string): Promise<string> {
  // Checked again: the cooldown or the list may have changed since the preview.
  const next = await nextAlertAllowedAt(business.id);
  if (next) return `An alert already went out today. Your next one can go from ${at(next)}.`;
  const subscribers = await activeSubscribers(business.id);
  if (!subscribers.length) return 'Nobody is asking for your news any more, so nothing was sent.';

  const slug = await ensureSlug(business);
  const alertId = await startAlert(business.id, text, subscribers.length);
  let sent = 0;
  for (const s of subscribers) {
    const ok = await sendAlertTemplate(s.phone, template()!, [business.name, text], slug, `STOPALERTS ${business.id}`).catch((err) => {
      console.error(`New-stock alert to ${s.phone} failed:`, err);
      return false;
    });
    if (ok) sent++;
  }
  await finishAlert(alertId, sent);
  const missed = subscribers.length - sent;
  return [
    `✅ Sent to ${sent} ${sent === 1 ? 'customer' : 'customers'}.${missed ? ` ${missed} didn’t go through (their number may not be on WhatsApp).` : ''}`,
    '',
    'Orders from it come through your shop page and record themselves. I’ll message you each one.',
  ].join('\n');
}
