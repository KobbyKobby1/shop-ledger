import { db } from '../../db/pool';
import { getBalance, listDebtors } from '../../db/credit';
import { formatGHS, internationalPhone, whatsappLink } from '../parser';
import { TIMEZONE, dayFromIso, formatShortDay } from '../dates';
import { getPromise } from '../../db/promises';
import { resolveCustomer } from '../names';
import { CommandHandler, Reply } from '../types';
import { debtLink, linkUrl } from '../../payments/links';
import { billingOn, hasPro } from '../../billing/plan';
import { paystackConfigured } from '../../payments/paystack';

const DATE = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, day: 'numeric', month: 'short' });

/**
 * REMIND <customer> [phone]  -> a tap-to-send WhatsApp link with a polite
 *     reminder of what the customer owes. The owner sends it from their own
 *     WhatsApp, so it costs nothing and needs no approved template. A phone
 *     number given here is saved on the customer for next time.
 * REMIND                     -> everyone who owes, as a menu to pick from
 */
export const handleRemind: CommandHandler = async (business, rest, rawMessage) => {
  const text = rest.trim();

  if (!text) {
    const debtors = await listDebtors(business.id);
    if (debtors.length === 0) return 'Good news: nobody owes you anything right now.';
    const total = debtors.reduce((sum, d) => sum + d.balance, 0);
    const reply: Reply = {
      text: `${debtors.length} ${debtors.length === 1 ? 'customer owes' : 'customers owe'} you ${formatGHS(total)}. Who should I remind?`,
      options: debtors.slice(0, 10).map((d) => ({
        id: `REMIND ${d.name}`,
        title: d.name.slice(0, 24),
        description: `Owes ${formatGHS(d.balance)}`,
      })),
    };
    return reply;
  }

  // "Kwame 0551234567" / "Kofi Mensah +233 55 123 4567": a trailing phone number is optional.
  // Any trailing digits count, so a too-short number gets "doesn't look like a phone number".
  const m = text.match(/^(.*?\S)\s+(\+?\d[\d\s\-]*)$/);
  const name = m ? m[1] : text;
  const typedPhone = m ? internationalPhone(m[2]) : null;
  if (m && !typedPhone) return `"${m[2].trim()}" doesn't look like a phone number. Try e.g. REMIND ${name} 0551234567`;

  const resolved = await resolveCustomer(business.id, name, rawMessage, false);
  if ('reply' in resolved) return resolved.reply;
  const { customer } = resolved;
  if (!customer) return `I don't have a customer called "${name}". Send OWED to see who owes you.`;

  const balance = await getBalance(business.id, customer.id);
  if (balance <= 0) return `${customer.name} doesn't owe you anything right now.`;

  if (typedPhone) await db.query('UPDATE customers SET phone = $2 WHERE id = $1', [customer.id, typedPhone]);
  const phone = typedPhone ?? (customer.phone ? internationalPhone(customer.phone) : null);
  if (!phone) {
    return `I don't have ${customer.name}'s number yet. Send it with the reminder, e.g.\nREMIND ${customer.name} 0551234567\n\nI'll remember it for next time.`;
  }

  // Their most recent credit purchase, so the reminder says what it was for.
  const { rows } = await db.query<{ product: string; quantity: string | null; created_at: Date }>(
    `SELECT COALESCE(p.name, s.product_name_raw) AS product, s.quantity, s.created_at
     FROM sales s LEFT JOIN products p ON p.id = s.product_id
     WHERE s.customer_id = $1 AND s.voided_at IS NULL AND lower(s.payment_method) = 'credit'
     ORDER BY s.created_at DESC LIMIT 1`,
    [customer.id]
  );
  const last = rows[0];
  const lastItem = last
    ? ` (latest: ${last.product}${last.quantity && parseFloat(last.quantity) !== 1 ? ` x${parseFloat(last.quantity)}` : ''} on ${DATE.format(last.created_at)})`
    : '';

  const promised = await getPromise(customer.id);
  // The pay link is a Pro feature; on Free the reminder asks them to pay you directly.
  const payLink = paystackConfigured() && hasPro(business);
  const message =
    `Hello ${customer.name}, this is ${business.name}. ` +
    `A friendly reminder that ${formatGHS(balance)} is still outstanding${lastItem}. ` +
    (promised ? `You said you'd pay by ${formatShortDay(dayFromIso(promised))}. ` : '') +
    (payLink
      ? `You can pay by MoMo or card here: ${linkUrl(await debtLink(business.id, customer.id, balance))} Thank you!`
      : `Please let us know when you can pay. Thank you!`);

  return [
    `*Reminder for ${customer.name}* (owes you ${formatGHS(balance)})`,
    'Tap the link to open WhatsApp with the message ready to send:',
    whatsappLink(phone, message),
    '',
    `The message: _${message}_`,
    '',
    payLink
      ? 'When they pay through the link, it records itself.'
      : `When they pay, send: PAID ${customer.name} ${balance}`,
    !payLink && billingOn() && paystackConfigured() ? '\nWith Shop Ledger Pro, reminders include a pay link and the payment records itself. Send PLAN to see Pro.' : null,
  ]
    .filter((l) => l !== null)
    .join('\n');
};
