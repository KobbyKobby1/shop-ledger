import { Business } from '../db/businesses';
import { TIMEZONE } from '../commands/dates';

// Billing: a 14-day trial of Pro, then Free (forever) unless the seller pays
// for Pro by the week, month or 3 months. PLAN_PRICE_GHS is the monthly price
// for sellers who haven't paid yet; a seller's first payment locks it
// (plan_price), so founding sellers keep it. Week and 3-month prices follow
// the seller's monthly price.
// ponytail: locked for good; to end a founding price after a year, update plan_price by hand.

/** The current monthly price, or null when billing isn't switched on (no PLAN_PRICE_GHS). */
export const listPrice = (): number | null => {
  const n = parseFloat(process.env.PLAN_PRICE_GHS ?? '');
  return Number.isFinite(n) && n > 0 ? n : null;
};
export const billingOn = () => listPrice() !== null;

/** What this seller pays per month. */
export const priceFor = (b: Pick<Business, 'plan_price'>): number | null => (b.plan_price ? parseFloat(b.plan_price) : listPrice());

export type Period = 'week' | 'month' | 'quarter';
export const PERIODS: Period[] = ['week', 'month', 'quarter'];
/** How long each period adds, as a Postgres interval. */
export const PERIOD_INTERVAL: Record<Period, string> = { week: '7 days', month: '1 month', quarter: '3 months' };
export const PERIOD_NAME: Record<Period, string> = { week: '1 week', month: '1 month', quarter: '3 months' };

/**
 * The price of each period from a monthly price. A week costs a bit more per
 * day (it's for sellers whose income comes and goes); 3 months saves a little.
 * GHS 50 a month -> 15 a week, 140 for 3 months.
 */
export function periodPrice(monthly: number, period: Period): number {
  if (period === 'week') return Math.round(monthly * 0.3);
  if (period === 'quarter') return Math.round(monthly * 2.8);
  return monthly;
}

export interface PlanState {
  /** trial and pro have every feature; free is the basic plan. */
  status: 'trial' | 'pro' | 'free';
  until: Date; // trial end, paid-until, or when Pro last ended
  daysLeft: number; // 0 on free
}

export function planState(b: Pick<Business, 'trial_ends_at' | 'paid_until'>, now = new Date()): PlanState {
  const trial = new Date(b.trial_ends_at);
  const paid = b.paid_until ? new Date(b.paid_until) : null;
  const daysLeft = (d: Date) => Math.max(0, Math.ceil((d.getTime() - now.getTime()) / 86_400_000));
  if (paid && paid > now) return { status: 'pro', until: paid, daysLeft: daysLeft(paid) };
  if (trial > now) return { status: 'trial', until: trial, daysLeft: daysLeft(trial) };
  const ended = paid && paid > trial ? paid : trial;
  return { status: 'free', until: ended, daysLeft: 0 };
}

/** Every feature: billing off, on trial, or paid up. */
export const hasPro = (b: Pick<Business, 'trial_ends_at' | 'paid_until'>, now = new Date()) =>
  !billingOn() || planState(b, now).status !== 'free';

/**
 * Pro features: the ones that bring money in or package the records up.
 * Everything else (recording, reports, debts, reminders, receipts, UNDO) is
 * free forever. EXPORT stays free on purpose: a seller can always take their
 * records with them (apps that held data hostage lost their users' trust).
 */
export const PRO_COMMANDS = new Set(['LINK', 'SHOP', 'STATEMENT', 'SUMMARY', 'NEW', 'POST']);

/** What a Pro command does, for the "that's part of Pro" reply. */
export const PRO_WHAT: Record<string, string> = {
  LINK: 'Payment links: customers pay by MoMo or card, and the sale records itself',
  SHOP: 'Your shop page: customers order and pay online',
  STATEMENT: 'PDF statements, ready for a bank or loan officer',
  SUMMARY: 'Automatic daily, weekly and monthly reports',
  NEW: 'New-stock alerts to customers who asked for your news',
  POST: 'Ready-made posts for your status, with your shop link',
};

/** One line per Pro feature, for PLAN and the trial-end message. */
export const PRO_FEATURES = [
  'Payment links: customers pay by MoMo or card, confirmed, so no fake screenshots',
  'Debt reminders that include a pay link',
  'Your own shop page for WhatsApp and Instagram orders',
  'PDF statements, ready for a bank or loan officer',
  'Automatic daily, weekly and monthly reports',
  'New-stock alerts to customers who asked for your news',
];

export const formatDate = (d: Date) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, day: 'numeric', month: 'short', year: 'numeric' }).format(d);
