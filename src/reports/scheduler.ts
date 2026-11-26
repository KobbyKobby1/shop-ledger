import { db } from '../db/pool';
import { Period, addDays, dayFromIso, formatShortDay, isPeriodEnd, isoDay, periodRange, timeNow, today, formatRange } from '../commands/dates';
import { getBalance } from '../db/credit';
import { clearPromise } from '../db/promises';
import { notifyOwner } from '../whatsapp/notify';
import { retryWhatsApp } from '../whatsapp/client';
import { billingOn, formatDate, hasPro, periodPrice, planState, priceFor, PERIOD_NAME } from '../billing/plan';
import { Business } from '../db/businesses';
import { trialEndingMessage } from '../commands/handlers/plan';
import { formatGHS } from '../commands/parser';
import { randomBytes } from 'crypto';
import { getSummary, summaryText } from './summary';
import { completePayment, linkUrl, subscriptionLink } from '../payments/links';
import { chargeAuthorization, paystackConfigured, verifyTransaction } from '../payments/paystack';
import { reviewCases } from '../payments/cases';

export const PERIOD_ORDER: Period[] = ['DAY', 'WEEK', 'MONTH', 'QUARTER', 'HALF', 'YEAR'];

export const PERIOD_LABELS: Record<Period, { name: string; when: string }> = {
  DAY: { name: 'Daily', when: 'every evening' },
  WEEK: { name: 'Weekly', when: 'every Sunday' },
  MONTH: { name: 'Monthly', when: 'on the last day of each month' },
  QUARTER: { name: 'Quarterly', when: 'on the last day of Mar, Jun, Sep and Dec' },
  HALF: { name: 'Half-yearly', when: 'on 30 Jun and 31 Dec' },
  YEAR: { name: 'Yearly', when: 'on 31 Dec' },
};

/**
 * Sends every automatic summary that's due: switched on, its send time has
 * passed today, today is the last day of its period, and it hasn't gone out
 * today. A summary missed while the server was down still goes out later the
 * same day. Each one is claimed with an UPDATE first, so with several servers
 * running only one of them sends it.
 */
export async function sendDueSummaries(now = new Date()): Promise<number> {
  const day = today(now);
  const { rows } = await db.query<{ business_id: number; period: Period; name: string; phone: string; trial_ends_at: Date; paid_until: Date | null }>(
    `SELECT s.business_id, s.period, b.name, b.owner_whatsapp_number AS phone, b.trial_ends_at, b.paid_until
     FROM summary_schedules s JOIN businesses b ON b.id = s.business_id
     WHERE s.send_time <= $1::time AND (s.last_sent_for IS NULL OR s.last_sent_for < $2::date)`,
    [timeNow(now), isoDay(day)]
  );

  let sent = 0;
  for (const row of rows) {
    // Automatic summaries are a Pro feature; on Free the schedule just waits.
    if (!isPeriodEnd(row.period, day) || !hasPro(row, now)) continue;
    try {
      const { rowCount } = await db.query(
        `UPDATE summary_schedules SET last_sent_for = $3
         WHERE business_id = $1 AND period = $2 AND (last_sent_for IS NULL OR last_sent_for < $3)`,
        [row.business_id, row.period, isoDay(day)]
      );
      if (rowCount === 0) continue; // another server got it

      const range = periodRange(row.period, false, day);
      const dates = formatRange(range.from, range.to);
      // Explicit dates, so tapping the button tomorrow still shows this period.
      const command = `REPORT ${range.from.d}/${range.from.m}/${range.from.y} - ${range.to.d}/${range.to.m}/${range.to.y}`;
      const fullReport = summaryText(row.name, range, await getSummary(row.business_id, range));
      await notifyOwner(row.phone, { text: fullReport }, {
        kind: 'summary',
        params: [`${PERIOD_LABELS[row.period].name.toLowerCase()} summary for ${dates}`],
        button: command,
      });
      sent++;
    } catch (err) {
      console.error(`Automatic ${row.period} summary for business ${row.business_id} failed:`, err);
    }
  }
  return sent;
}

// Plan reminders go out from this time of day (Accra): 3 days before the trial
// or Pro ends (1 day for a weekly plan) and on the day itself. Sellers with
// auto-renew on aren't reminded; they're told when the card is charged.
const REMINDER_TIME = '10:00';

/** Sends "your trial / Pro ends ..." messages that are due. Each is claimed first so only one server sends it. */
export async function sendPlanReminders(now = new Date()): Promise<number> {
  if (!billingOn() || timeNow(now) < REMINDER_TIME) return 0;
  const day = today(now);
  const { rows } = await db.query<Business>(
    `SELECT * FROM businesses
     WHERE (plan_reminded_for IS NULL OR plan_reminded_for < $1::date) AND NOT autorenew
       AND GREATEST(trial_ends_at, COALESCE(paid_until, trial_ends_at)) BETWEEN $2 AND $2::timestamptz + interval '4 days'`,
    [isoDay(day), now]
  );
  let sent = 0;
  for (const b of rows) {
    const plan = planState(b, now);
    const endsOn = isoDay(today(plan.until));
    const daysBefore = plan.status === 'pro' && b.renew_period === 'week' ? [1, 0] : [3, 0];
    if (!daysBefore.some((n) => isoDay(addDays(day, n)) === endsOn)) continue;
    try {
      const { rowCount } = await db.query(
        `UPDATE businesses SET plan_reminded_for = $2 WHERE id = $1 AND (plan_reminded_for IS NULL OR plan_reminded_for < $2)`,
        [b.id, isoDay(day)]
      );
      if (rowCount === 0) continue;
      const when = endsOn === isoDay(day) ? 'today' : `on ${formatDate(plan.until)}`;
      const message =
        plan.status === 'trial'
          ? await trialEndingMessage(b, when)
          : {
              text: `Your Shop Ledger Pro ends ${when}. Renew to keep pay links, your shop page and automatic reports. If you don't, you move to Free: recording and reports carry on, and your records stay yours.`,
              options: [{ id: 'PLAN', title: 'Renew Pro' }],
            };
      await notifyOwner(b.owner_whatsapp_number, message, { kind: 'plan', params: [`ending ${when}`] });
      sent++;
    } catch (err) {
      console.error(`Plan reminder for business ${b.id} failed:`, err);
    }
  }
  return sent;
}

// Promise nudges go out from this time of day (Accra): 3 days before a
// customer's promised day, the day before, and on the day, so the seller
// isn't caught by surprise and can send a friendly reminder in one tap.
const PROMISE_TIME = '09:00';

/** Sends the promise nudges that are due. Each promise is claimed per day first, so only one server sends it. */
export async function sendPromiseNudges(now = new Date()): Promise<number> {
  if (timeNow(now) < PROMISE_TIME) return 0;
  const day = isoDay(today(now));
  const { rows } = await db.query<{ business_id: number; customer_id: number; name: string; phone: string; days: number; due: string }>(
    `UPDATE payment_promises p SET nudged_for = $1::date
     FROM customers c, businesses b
     WHERE c.id = p.customer_id AND b.id = p.business_id
       AND (p.promised_for - $1::date) IN (3, 1, 0)
       AND (p.nudged_for IS NULL OR p.nudged_for < $1::date)
     RETURNING p.business_id, p.customer_id, c.name, b.owner_whatsapp_number AS phone,
               (p.promised_for - $1::date) AS days, to_char(p.promised_for, 'YYYY-MM-DD') AS due`,
    [day]
  );
  let sent = 0;
  for (const p of rows) {
    try {
      const balance = await getBalance(p.business_id, p.customer_id);
      if (balance <= 0) {
        await clearPromise(p.customer_id); // already paid: nothing to nudge about
        continue;
      }
      const date = formatShortDay(dayFromIso(p.due));
      const amount = formatGHS(balance);
      const text =
        p.days === 0
          ? `*${p.name} promised to pay you ${amount} today.*\nIf it hasn't come in yet, a friendly reminder now can help.`
          : p.days === 1
            ? `*${p.name}'s payment of ${amount} is due tomorrow* (${date}).\nA quick reminder today makes it easier for them to pay on time.`
            : `Heads-up: *${p.name} promised to pay you ${amount} by ${date}*, in 3 days.`;
      await notifyOwner(
        p.phone,
        {
          text,
          options: [
            { id: `REMIND ${p.name}`, title: `Remind ${p.name}`.slice(0, 20) },
            { id: 'OWED', title: 'Who owes me' },
          ],
        },
        { kind: 'promise', params: [p.name, amount, p.days === 0 ? 'today' : `by ${date}`], button: `REMIND ${p.name}` }
      );
      sent++;
    } catch (err) {
      console.error(`Promise nudge for customer ${p.customer_id} failed:`, err);
    }
  }
  return sent;
}

/**
 * Card auto-renew, for sellers who switched it on: when Pro is about to end
 * (within 12 hours), charge the saved card for the same period. The charge
 * is recorded like any plan payment (verify, then completePayment), which
 * also tells the seller. renew_tried_for is claimed first, so each Pro period
 * is charged at most once; if it fails, the seller gets a pay link instead.
 */
export async function renewPlans(now = new Date()): Promise<number> {
  if (!billingOn() || !paystackConfigured()) return 0;
  const { rows } = await db.query<Business & { renew_email: string | null }>(
    `UPDATE businesses SET renew_tried_for = paid_until::date
     WHERE autorenew AND renew_auth IS NOT NULL AND renew_email IS NOT NULL
       AND paid_until BETWEEN $1::timestamptz - interval '3 days' AND $1::timestamptz + interval '12 hours'
       AND (renew_tried_for IS NULL OR renew_tried_for < paid_until::date)
     RETURNING *`,
    [now]
  );
  let renewed = 0;
  for (const b of rows) {
    const period = b.renew_period ?? 'month';
    const price = periodPrice(priceFor(b)!, period);
    const code = await subscriptionLink(b.id, price, period);
    const reference = `SL-${code}-${randomBytes(16).toString('hex')}`;
    try {
      await chargeAuthorization({ email: b.renew_email!, amountGhs: price, authorizationCode: b.renew_auth!, reference });
      if ((await completePayment(await verifyTransaction(reference))) === 'recorded') {
        renewed++;
        continue;
      }
    } catch (err) {
      console.error(`Auto-renew for business ${b.id} failed:`, err);
    }
    await notifyOwner(
      b.owner_whatsapp_number,
      {
        text: `I couldn't renew Pro on your ${b.renew_card ?? 'card'} (${formatGHS(price)} for ${PERIOD_NAME[period]}). Nothing was charged. You can pay here by MoMo or card:\n${linkUrl(code)}`,
      },
      { kind: 'plan', params: ['renewal failed'] }
    ).catch((err) => console.error(`Auto-renew notice for business ${b.id} failed:`, err));
  }
  return renewed;
}

/**
 * Daily tidy-up. WhatsApp message ids are only needed while Meta might still
 * retry: keep a week. Unfinished checkouts (opened, never paid) older than 30
 * days go too; they were never sales. Debt links stay, since a reminder the
 * customer still has points at one.
 */
export async function pruneProcessedMessages(): Promise<void> {
  await db.query(`DELETE FROM processed_messages WHERE received_at < now() - interval '7 days'`);
  await db.query(`DELETE FROM payment_links WHERE status = 'open' AND kind <> 'debt' AND created_at < now() - interval '30 days'`);
}

/** Checks for due summaries and plan reminders every minute, and prunes old message ids daily. */
/**
 * The safety net for payments. A payment is normally recorded when Paystack's
 * webhook arrives or when the customer comes back to our page. If both are
 * missed (the customer closed the page while our server was down), the
 * customer has paid but nothing is recorded. So every few minutes, ask
 * Paystack about each checkout opened 5 minutes to 24 hours ago that is still
 * unpaid; completePayment records it exactly once, with the same checks as
 * the webhook (success, exact amount, GHS). Unpaid or abandoned ones are left.
 * ponytail: re-asks about each open checkout every run for a day; fine at
 * pilot scale, add a last_checked column if there are ever thousands.
 */
export async function reconcilePayments(): Promise<{ checked: number; recorded: number }> {
  if (!paystackConfigured()) return { checked: 0, recorded: 0 };
  const { rows } = await db.query<{ ref: string }>(
    `SELECT paystack_reference AS ref FROM payment_links
     WHERE status = 'open' AND paystack_reference IS NOT NULL
       AND COALESCE(checkout_at, created_at) BETWEEN now() - interval '24 hours' AND now() - interval '5 minutes'
     ORDER BY COALESCE(checkout_at, created_at) LIMIT 50`
  );
  let recorded = 0;
  for (const { ref } of rows) {
    try {
      if ((await completePayment(await verifyTransaction(ref))) === 'recorded') {
        recorded++;
        console.log(`Payment ${ref} recorded by the safety-net check (webhook and return were both missed).`);
      }
    } catch (err) {
      // Paystack doesn't know this reference (the customer never reached checkout) or didn't answer: try next run.
      if (!String(err).includes('(404)') && !String(err).includes('(400)')) console.error(`Checking payment ${ref} failed:`, err);
    }
  }
  return { checked: rows.length, recorded };
}

/** Runs the background jobs; returns their timers so a shutdown can stop them. */
export function startSummaryScheduler(): NodeJS.Timeout[] {
  const run = () => {
    sendDueSummaries().catch((err) => console.error('Summary scheduler failed:', err));
    sendPlanReminders().catch((err) => console.error('Plan reminders failed:', err));
    renewPlans().catch((err) => console.error('Auto-renew failed:', err));
    sendPromiseNudges().catch((err) => console.error('Promise nudges failed:', err));
    retryWhatsApp().catch((err) => console.error('WhatsApp retries failed:', err));
    reviewCases().catch((err) => console.error('Refund case review failed:', err));
  };
  const prune = () => pruneProcessedMessages().catch((err) => console.error('Pruning processed messages failed:', err));
  const reconcile = () => reconcilePayments().catch((err) => console.error('Payment safety-net check failed:', err));
  void run();
  void prune();
  // Also once at start: a restart mustn't push a missed payment back another 5 minutes.
  void reconcile();
  return [setInterval(run, 60_000), setInterval(prune, 86_400_000), setInterval(reconcile, 5 * 60_000)];
}
