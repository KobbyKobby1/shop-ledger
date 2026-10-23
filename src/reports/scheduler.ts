import { db } from '../db/pool';
import { Period, addDays, isPeriodEnd, isoDay, periodRange, timeNow, today, formatRange } from '../commands/dates';
import { notifyOwner } from '../whatsapp/notify';
import { billingOn, formatDate } from '../billing/plan';
import { getSummary, summaryText } from './summary';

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
  const { rows } = await db.query<{ business_id: number; period: Period; name: string; phone: string }>(
    `SELECT s.business_id, s.period, b.name, b.owner_whatsapp_number AS phone
     FROM summary_schedules s JOIN businesses b ON b.id = s.business_id
     WHERE s.send_time <= $1::time AND (s.last_sent_for IS NULL OR s.last_sent_for < $2::date)`,
    [timeNow(now), isoDay(day)]
  );

  let sent = 0;
  for (const row of rows) {
    if (!isPeriodEnd(row.period, day)) continue;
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

// Plan reminders go out from this time of day (Accra), 3 days before the plan
// ends and on the day itself.
const REMINDER_TIME = '10:00';
const REMIND_DAYS_BEFORE = [3, 0];

/** Sends "your plan ends on ..." reminders that are due. Each is claimed first so only one server sends it. */
export async function sendPlanReminders(now = new Date()): Promise<number> {
  if (!billingOn() || timeNow(now) < REMINDER_TIME) return 0;
  const day = today(now);
  const { rows } = await db.query<{ id: number; phone: string; ends: Date }>(
    `SELECT id, owner_whatsapp_number AS phone, GREATEST(trial_ends_at, COALESCE(paid_until, trial_ends_at)) AS ends
     FROM businesses
     WHERE (plan_reminded_for IS NULL OR plan_reminded_for < $1::date)
       AND GREATEST(trial_ends_at, COALESCE(paid_until, trial_ends_at)) BETWEEN $2 AND $2::timestamptz + interval '4 days'`,
    [isoDay(day), now]
  );
  let sent = 0;
  for (const b of rows) {
    const endsOn = isoDay(today(new Date(b.ends)));
    if (!REMIND_DAYS_BEFORE.some((n) => isoDay(addDays(day, n)) === endsOn)) continue;
    try {
      const { rowCount } = await db.query(
        `UPDATE businesses SET plan_reminded_for = $2 WHERE id = $1 AND (plan_reminded_for IS NULL OR plan_reminded_for < $2)`,
        [b.id, isoDay(day)]
      );
      if (rowCount === 0) continue;
      const when = endsOn === isoDay(day) ? 'today' : `on ${formatDate(new Date(b.ends))}`;
      await notifyOwner(
        b.phone,
        {
          text: `Your Shop Ledger plan ends ${when}. Renew now to keep recording sales and taking payments. Your records stay yours either way.`,
          options: [{ id: 'SUBSCRIBE', title: 'Renew my plan' }],
        },
        { kind: 'plan', params: [`ending ${when}`] }
      );
      sent++;
    } catch (err) {
      console.error(`Plan reminder for business ${b.id} failed:`, err);
    }
  }
  return sent;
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
export function startSummaryScheduler(): NodeJS.Timeout {
  const run = () => {
    sendDueSummaries().catch((err) => console.error('Summary scheduler failed:', err));
    sendPlanReminders().catch((err) => console.error('Plan reminders failed:', err));
  };
  const prune = () => pruneProcessedMessages().catch((err) => console.error('Pruning processed messages failed:', err));
  void run();
  void prune();
  setInterval(prune, 86_400_000);
  return setInterval(run, 60_000);
}
