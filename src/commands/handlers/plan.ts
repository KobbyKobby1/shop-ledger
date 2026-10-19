import { billingOn, formatDate, planState, priceFor } from '../../billing/plan';
import { linkUrl, subscriptionLink } from '../../payments/links';
import { paystackConfigured } from '../../payments/paystack';
import { formatGHS } from '../parser';
import { CommandHandler } from '../types';

/** PLAN -> trial / paid-until / ended, and what it costs. */
export const handlePlan: CommandHandler = async (business) => {
  const price = priceFor(business);
  if (!billingOn() || price === null) return 'Shop Ledger is free for you right now. Enjoy! 🎉';
  const p = planState(business);
  const status =
    p.status === 'trial'
      ? `Free trial: ${p.daysLeft} ${p.daysLeft === 1 ? 'day' : 'days'} left (ends ${formatDate(p.until)}).`
      : p.status === 'active'
        ? `Your plan is paid until ${formatDate(p.until)}. ✅`
        : `Your plan ended on ${formatDate(p.until)}. You can still see your reports and statements; renew to record new sales.`;
  return {
    text: `${status}\nPlan: ${formatGHS(price)} a month. Everything included: records, reports, debts, payment links and your shop page.`,
    options: [{ id: 'SUBSCRIBE', title: p.status === 'trial' ? 'Pay for a month' : 'Renew my plan' }],
  };
};

/** SUBSCRIBE -> a payment link for one month (MoMo or card), which extends the plan when paid. */
export const handleSubscribe: CommandHandler = async (business) => {
  const price = priceFor(business);
  if (!billingOn() || price === null) return 'Shop Ledger is free for you right now. Nothing to pay. 🎉';
  if (!paystackConfigured()) return 'Payments aren’t set up yet. Please try again later.';
  const p = planState(business);
  const from = p.status === 'expired' ? 'today' : formatDate(p.until);
  return [
    `Pay ${formatGHS(price)} for one month of Shop Ledger (starts ${from}, so no days are lost):`,
    linkUrl(await subscriptionLink(business.id, price)),
    '',
    'MoMo or card. I’ll confirm here as soon as it’s paid.',
  ].join('\n');
};
