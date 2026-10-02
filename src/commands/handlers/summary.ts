import { db } from '../../db/pool';
import { Period, parsePeriod, parseTime } from '../dates';
import { PERIOD_LABELS, PERIOD_ORDER } from '../../reports/scheduler';
import { CommandHandler } from '../types';

const DEFAULT_TIME = '20:00';

const HOW_TO = `To change them:
SUMMARY DAILY ON (or WEEKLY, MONTHLY, QUARTERLY, HALF-YEARLY, YEARLY)
SUMMARY DAILY ON 21:30 (pick the time)
SUMMARY MONTHLY OFF
SUMMARY TIME 9pm (change the time for all)
SUMMARY OFF (stop all)`;

/**
 * SUMMARY                        -> which automatic summaries are on
 * SUMMARY <period> [ON|OFF] [time] -> switch one on (default 8pm) or off
 * SUMMARY TIME <time>            -> change the time for all of them
 * SUMMARY OFF                    -> switch all off
 * All are off until the owner switches one on.
 */
export const handleSummary: CommandHandler = async (business, rest) => {
  const text = rest.trim();
  const upper = text.toUpperCase();

  if (!text) return status(business.id);

  if (upper === 'OFF') {
    await db.query('DELETE FROM summary_schedules WHERE business_id = $1', [business.id]);
    return `All automatic summaries are off. You can still ask any time: REPORT, REPORT MONTH, STATEMENT...`;
  }

  const timeOnly = upper.match(/^TIME\s+(.+)$/);
  if (timeOnly) {
    const time = parseTime(timeOnly[1]);
    if (!time) return `Couldn't read the time "${timeOnly[1]}". e.g. SUMMARY TIME 21:30 or SUMMARY TIME 9pm`;
    const { rowCount } = await db.query('UPDATE summary_schedules SET send_time = $2 WHERE business_id = $1', [business.id, time]);
    return rowCount
      ? `Your automatic summaries will now go out at ${time}.`
      : `You don't have any automatic summaries on yet. e.g. SUMMARY DAILY ON ${time}`;
  }

  // "<period words> [ON|OFF] [at] [time]", e.g. "daily on 9:30 pm", "monthly off", "weekly 21:00".
  let words = text.split(/\s+/);
  let time: string | null = null;
  for (const n of [2, 1]) {
    const t = words.length > n ? parseTime(words.slice(-n).join(' ')) : null;
    if (t) {
      time = t;
      words = words.slice(0, -n);
      break;
    }
  }
  if (words[words.length - 1]?.toUpperCase() === 'AT') words.pop();
  let on = true;
  const last = words[words.length - 1]?.toUpperCase();
  if (last === 'ON' || last === 'OFF') {
    on = last === 'ON';
    words.pop();
  }
  const parsed = words.length ? parsePeriod(words.join(' ')) : null;
  if (!parsed) return `Couldn't read that.\n\n${HOW_TO}`;
  const { name, when } = PERIOD_LABELS[parsed.period];

  if (!on) {
    await db.query('DELETE FROM summary_schedules WHERE business_id = $1 AND period = $2', [business.id, parsed.period]);
    return `${name} summary is off.`;
  }

  const { rows } = await db.query<{ send_time: string }>(
    `INSERT INTO summary_schedules (business_id, period, send_time)
     VALUES ($1, $2, COALESCE($3::time, $4::time))
     ON CONFLICT (business_id, period) DO UPDATE SET send_time = COALESCE($3::time, summary_schedules.send_time)
     RETURNING to_char(send_time, 'HH24:MI') AS send_time`,
    [business.id, parsed.period, time, DEFAULT_TIME]
  );
  return `✅ ${name} summary is on: sent ${when} at ${rows[0].send_time}, with a button to see the full report.`;
};

async function status(businessId: number): Promise<string> {
  const { rows } = await db.query<{ period: Period; send_time: string }>(
    `SELECT period, to_char(send_time, 'HH24:MI') AS send_time FROM summary_schedules WHERE business_id = $1`,
    [businessId]
  );
  const on = new Map(rows.map((r) => [r.period, r.send_time]));
  const lines = PERIOD_ORDER.map((p) => {
    const time = on.get(p);
    return `${PERIOD_LABELS[p].name}: ${time ? `✅ on, ${PERIOD_LABELS[p].when} at ${time}` : 'off'}`;
  });
  return [`Automatic summaries:`, ...lines, '', HOW_TO].join('\n');
}
