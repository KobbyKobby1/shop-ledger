import { Business } from '../db/businesses';
import { TIMEZONE } from '../commands/dates';

// Billing: 14-day trial, then a monthly plan paid through a SUBSCRIBE link.
// PLAN_PRICE_GHS is the price for sellers who haven't paid yet; a seller's
// first payment locks their price (plan_price), so founding sellers keep it.
// ponytail: locked for good; to end a founding price after a year, update plan_price by hand.

/** The current monthly price, or null when billing isn't switched on (no PLAN_PRICE_GHS). */
export const listPrice = (): number | null => {
  const n = parseFloat(process.env.PLAN_PRICE_GHS ?? '');
  return Number.isFinite(n) && n > 0 ? n : null;
};
export const billingOn = () => listPrice() !== null;

/** What this seller pays per month. */
export const priceFor = (b: Pick<Business, 'plan_price'>): number | null => (b.plan_price ? parseFloat(b.plan_price) : listPrice());

export interface PlanState {
  status: 'trial' | 'active' | 'expired';
  until: Date; // trial end, paid-until, or when it lapsed
  daysLeft: number; // 0 when expired
}

export function planState(b: Pick<Business, 'trial_ends_at' | 'paid_until'>, now = new Date()): PlanState {
  const trial = new Date(b.trial_ends_at);
  const paid = b.paid_until ? new Date(b.paid_until) : null;
  const daysLeft = (d: Date) => Math.max(0, Math.ceil((d.getTime() - now.getTime()) / 86_400_000));
  if (paid && paid > now) return { status: 'active', until: paid, daysLeft: daysLeft(paid) };
  if (trial > now) return { status: 'trial', until: trial, daysLeft: daysLeft(trial) };
  const lapsed = paid && paid > trial ? paid : trial;
  return { status: 'expired', until: lapsed, daysLeft: 0 };
}

/** Writes are blocked only once billing is on and the plan has lapsed. */
export const isLocked = (b: Pick<Business, 'trial_ends_at' | 'paid_until'>, now = new Date()) =>
  billingOn() && planState(b, now).status === 'expired';

/**
 * Commands an expired seller can still use: reading and exporting their own
 * data is never locked, only recording new things.
 */
export const ALLOWED_WHEN_EXPIRED = new Set(['HELP', 'REPORT', 'STATEMENT', 'EXPORT', 'OWED', 'OWING', 'EXCEPTIONS', 'RECEIPT', 'PLAN', 'SUBSCRIBE', 'DELETE', 'SUPPORT', 'CASE', 'REGISTER']);

export const formatDate = (d: Date) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, day: 'numeric', month: 'short', year: 'numeric' }).format(d);
