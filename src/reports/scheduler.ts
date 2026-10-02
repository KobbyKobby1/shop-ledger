import { db } from '../db/pool';
import { Period, isPeriodEnd, isoDay, periodRange, timeNow, today, formatRange } from '../commands/dates';
import { sendSummaryNotice } from '../whatsapp/client';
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
      await sendSummaryNotice(row.phone, `${PERIOD_LABELS[row.period].name.toLowerCase()} summary for ${dates}`, command, {
        text: fullReport,
      });
      sent++;
    } catch (err) {
      console.error(`Automatic ${row.period} summary for business ${row.business_id} failed:`, err);
    }
  }
  return sent;
}

/** Checks for due summaries every minute while the server runs. */
export function startSummaryScheduler(): NodeJS.Timeout {
  const run = () => sendDueSummaries().catch((err) => console.error('Summary scheduler failed:', err));
  void run();
  return setInterval(run, 60_000);
}
