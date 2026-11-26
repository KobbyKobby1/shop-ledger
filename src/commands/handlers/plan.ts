import { db } from '../../db/pool';
import { Business } from '../../db/businesses';
import { PERIODS, PERIOD_NAME, PRO_FEATURES, Period, billingOn, formatDate, periodPrice, planState, priceFor } from '../../billing/plan';
import { linkUrl, subscriptionLink } from '../../payments/links';
import { paystackConfigured } from '../../payments/paystack';
import { publicUrl } from '../../payments/pages';
import { listDebtorsWithAge } from '../../db/credit';
import { formatGHS } from '../parser';
import { CommandHandler, Reply, ReplyOption } from '../types';

const PERIOD_WORD: Record<string, Period> = { WEEK: 'week', WEEKLY: 'week', MONTH: 'month', MONTHLY: 'month', QUARTER: 'quarter', '3': 'quarter', '3MONTHS': 'quarter' };

/** The three ways to pay for Pro, as buttons. */
function payOptions(monthly: number): ReplyOption[] {
  return PERIODS.map((p) => ({
    id: `SUBSCRIBE ${p.toUpperCase()}`,
    // WhatsApp button titles stop at 20 characters: "3 months · GHS 140" fits, "GHS 140.00" wouldn't.
    title: `${p === 'quarter' ? '3 months' : p === 'week' ? '1 week' : '1 month'} · ${formatGHS(periodPrice(monthly, p)).replace(/\.00$/, '')}`.slice(0, 20),
  }));
}

const priceLines = (monthly: number) =>
  `${formatGHS(periodPrice(monthly, 'week'))} a week · ${formatGHS(monthly)} a month · ${formatGHS(periodPrice(monthly, 'quarter'))} for 3 months`;

/**
 * PLAN       -> where you are (trial, Pro, Free), what Pro adds, how to pay
 * PLAN FREE  -> "I'll stay on Free" (from the trial-end message)
 */
export const handlePlan: CommandHandler = async (business, rest) => {
  const monthly = priceFor(business);
  if (!billingOn() || monthly === null) return 'Shop Ledger is free for you right now, with every feature. Enjoy!';
  const p = planState(business);

  if (/^free\b/i.test(rest.trim())) {
    return p.status === 'free'
      ? "You're on Free. Recording, reports, debts and reminders stay free for good. Send PLAN whenever you want Pro."
      : `No problem. You'll move to Free when your ${p.status === 'trial' ? 'trial' : 'Pro plan'} ends on ${formatDate(p.until)}, and nothing is charged. Your records stay as they are.`;
  }

  const status =
    p.status === 'trial'
      ? `*Your Pro trial:* ${p.daysLeft} ${p.daysLeft === 1 ? 'day' : 'days'} left (ends ${formatDate(p.until)}). After that you move to Free unless you choose Pro.`
      : p.status === 'pro'
        ? `*You're on Pro*, paid until ${formatDate(p.until)}.${business.autorenew ? ` It renews automatically on your ${business.renew_card ?? 'card'} (send AUTORENEW OFF to stop).` : ''}`
        : `*You're on Free.* Recording sales, expenses and debts, reports, reminders and EXPORT are free for good.`;
  return {
    text: [
      status,
      '',
      '*Pro adds*',
      ...PRO_FEATURES.map((f) => `• ${f}`),
      '',
      `*Price:* ${priceLines(monthly)}. Pay by MoMo or card. Nothing renews unless you switch it on.`,
      `\nCompare plans: ${publicUrl()}/plans`,
    ]
      .filter((l) => l !== null)
      .join('\n'),
    options: payOptions(monthly),
  };
};

/** SUBSCRIBE [WEEK|MONTH|3 MONTHS] -> a payment link for that much Pro (MoMo or card). */
export const handleSubscribe: CommandHandler = async (business, rest) => {
  const monthly = priceFor(business);
  if (!billingOn() || monthly === null) return 'Shop Ledger is free for you right now. Nothing to pay.';
  if (!paystackConfigured()) return 'Payments aren’t set up yet. Please try again later.';
  const word = rest.trim().toUpperCase().replace(/\s+/g, '');
  const period = PERIOD_WORD[word] ?? (word ? null : 'month');
  if (!period) return { text: 'How long would you like Pro for?', options: payOptions(monthly) };

  const price = periodPrice(monthly, period);
  const p = planState(business);
  const from = p.status === 'free' ? 'today' : formatDate(p.until);
  return [
    `Here's your link for ${PERIOD_NAME[period]} of Shop Ledger Pro: *${formatGHS(price)}*`,
    linkUrl(await subscriptionLink(business.id, price, period)),
    '',
    `It starts ${from}, so you don't lose any days. Pay by MoMo or card, and I'll confirm here as soon as it's paid.`,
  ].join('\n');
};

/** AUTORENEW ON | OFF -> card auto-renew of Pro. On only with a card already used for Pro. */
export const handleAutorenew: CommandHandler = async (business, rest) => {
  const want = rest.trim().toUpperCase();
  if (want === 'OFF') {
    await db.query('UPDATE businesses SET autorenew = false WHERE id = $1', [business.id]);
    return "Auto-renew is off. Nothing will be charged; I'll remind you before Pro ends so you can pay by MoMo or card.";
  }
  if (want !== 'ON' && want !== 'CONFIRM') {
    return business.autorenew
      ? `Auto-renew is on (${business.renew_card ?? 'your card'}). Send AUTORENEW OFF to stop it.`
      : 'Auto-renew is off. To switch it on, pay for Pro by card and tick "save it so Pro can renew automatically", then send AUTORENEW ON.';
  }
  if (!business.renew_auth) {
    return 'Auto-renew works with a saved card. Pay for Pro by card (send PLAN) and tick "save it so Pro can renew automatically" on the payment page.';
  }
  const monthly = priceFor(business)!;
  const period = business.renew_period ?? 'month';
  const charge = `${formatGHS(periodPrice(monthly, period))} for ${PERIOD_NAME[period]}`;
  // Whoever paid may not be the seller: show exactly which card and email will be charged first.
  if (want === 'ON') {
    const { rows } = await db.query<{ renew_email: string | null }>('SELECT renew_email FROM businesses WHERE id = $1', [business.id]);
    const email = (rows[0]?.renew_email ?? '').replace(/^(.)[^@]*(@.*)$/, '$1•••$2');
    return {
      text: `Auto-renew would charge *${business.renew_card ?? 'the saved card'}*${email ? ` (${email})` : ''} ${charge} each time Pro ends.\n\nOnly switch it on if this is your own card.`,
      options: [
        { id: 'AUTORENEW CONFIRM', title: "Yes, it's my card" },
        { id: 'AUTORENEW OFF', title: 'No, leave it off' },
      ],
    };
  }
  await db.query('UPDATE businesses SET autorenew = true WHERE id = $1', [business.id]);
  return `✅ Auto-renew is on. When Pro ends I'll charge ${charge} to your ${business.renew_card ?? 'card'} and tell you here. Send AUTORENEW OFF any time to stop it.`;
};

/**
 * What a seller has done with Shop Ledger so far, for the trial-end message:
 * real numbers, not a sales pitch. Null when there's nothing worth showing.
 */
export async function trialRecap(business: Pick<Business, 'id' | 'created_at'>): Promise<string | null> {
  const [{ rows }, debtors] = await Promise.all([
    db.query<{ sales: string; total: string; collected: string }>(
      `SELECT
         (SELECT COUNT(*) FROM sales WHERE business_id = $1 AND voided_at IS NULL) AS sales,
         (SELECT COALESCE(SUM(amount), 0) FROM sales WHERE business_id = $1 AND voided_at IS NULL) AS total,
         (SELECT COALESCE(SUM(amount), 0) FROM payment_links WHERE business_id = $1 AND status = 'paid' AND kind <> 'subscription') AS collected`,
      [business.id]
    ),
    listDebtorsWithAge(business.id),
  ]);
  const r = rows[0];
  const owed = debtors.reduce((s, d) => s + d.balance, 0);
  const sales = Number(r.sales);
  if (!sales && !owed) return null;
  const days = Math.max(1, Math.round((Date.now() - new Date(business.created_at).getTime()) / 86_400_000));
  return [
    `In ${days} ${days === 1 ? 'day' : 'days'} with Shop Ledger you:`,
    `• recorded ${sales} ${sales === 1 ? 'sale' : 'sales'} (${formatGHS(parseFloat(r.total))})`,
    owed > 0 ? `• are tracking ${formatGHS(owed)} owed to you by ${debtors.length} ${debtors.length === 1 ? 'customer' : 'customers'}` : null,
    parseFloat(r.collected) > 0 ? `• collected ${formatGHS(parseFloat(r.collected))} through pay links` : null,
  ]
    .filter(Boolean)
    .join('\n');
}

/** The trial-end message: their numbers, then a clear choice. */
export async function trialEndingMessage(business: Business, endsWhen: string): Promise<Reply> {
  const recap = await trialRecap(business);
  return {
    text: [
      `Your Shop Ledger Pro trial ends ${endsWhen}.`,
      recap ? `\n${recap}` : null,
      '',
      'Keep Pro for pay links, your shop page, PDF statements and automatic reports. Or stay on Free: recording, reports, debts and reminders stay free for good, and your records are always yours.',
    ]
      .filter((l) => l !== null)
      .join('\n'),
    options: [
      { id: 'PLAN', title: 'Keep Pro' },
      { id: 'PLAN FREE', title: 'Stay on Free' },
    ],
  };
}
