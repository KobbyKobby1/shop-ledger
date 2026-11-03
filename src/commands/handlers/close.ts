import { db } from '../../db/pool';
import { isoDay, periodRange, today } from '../dates';
import { formatGHS, parseAmount } from '../parser';
import { getSummary, moneyReceived, moneyPaidOut, closeVerdict } from '../../reports/summary';
import { CommandHandler } from '../types';

// "820 | start 300", "820 started with 300", "820, float 300" -> counted 820, opening 300.
const WITH_START = /^(.*?)(?:\s*[|,]\s*|\s+)(?:start(?:ed)?(?:\s+with)?|float|opening)\s+(.+)$/i;

/** Reads an amount where 0 is allowed (an empty till is a real count). */
const readCount = (text: string): number | null => (/^\s*0+(\.0+)?\s*$/.test(text) ? 0 : parseAmount(text));

/**
 * CLOSE <counted> [| start <amount>]  -> end-of-day check: the cash + MoMo you
 *     counted vs what today's records say should be there
 * CLOSE                               -> how much you should have, before counting
 *
 * Should have = what you started the day with (default 0)
 *             + money in today (sales paid now + customer credit repaid)
 *             - money out today (expenses paid now + payments to suppliers).
 * Sending CLOSE again the same day replaces the earlier count.
 */
export const handleClose: CommandHandler = async (business, rest, rawMessage) => {
  const day = periodRange('DAY', false, today());
  const s = await getSummary(business.id, day);
  const moneyIn = moneyReceived(s);
  const moneyOut = moneyPaidOut(s);

  const text = rest.trim();
  const m = text.match(WITH_START);
  const countedText = m ? m[1] : text;
  const opening = m ? readCount(m[2]) : 0;
  if (opening === null) return `Couldn't read the starting amount "${m![2]}". e.g. CLOSE 820 | start 300`;

  const expected = Math.round((opening + moneyIn - moneyOut) * 100) / 100;
  const breakdown = [
    opening > 0 ? `Started with: ${formatGHS(opening)}` : null,
    `Money in today: ${formatGHS(moneyIn)} (sales paid + credit repaid)`,
    `Money out today: ${formatGHS(moneyOut)} (expenses paid + paid to suppliers)`,
    `You should have: ${formatGHS(expected)}`,
  ];
  // Paid out more than came in: the difference came from money the day started with.
  const startHint =
    expected < 0
      ? `\nYou paid out more than came in today, so some of it came from money you already had. Add what you started the day with, e.g. CLOSE 820 | start ${formatGHS(-expected).replace('GHS ', '')}`
      : null;

  if (!countedText) {
    return [
      ...breakdown,
      '',
      "Count today's cash and MoMo, then send e.g. CLOSE 820 (add | start 300 if you began the day with money in the till)",
      startHint,
    ]
      .filter((line) => line !== null)
      .join('\n');
  }

  const counted = readCount(countedText);
  if (counted === null) return `Couldn't read that amount. Send what you counted, e.g. CLOSE 820 (or CLOSE 820 | start 300)`;

  await db.query(
    `INSERT INTO daily_closes (business_id, day, counted, expected, opening, raw_message)
     VALUES ($1, $2::date, $3, $4, $5, $6)
     ON CONFLICT (business_id, day)
     DO UPDATE SET counted = EXCLUDED.counted, expected = EXCLUDED.expected, opening = EXCLUDED.opening,
                   raw_message = EXCLUDED.raw_message, updated_at = now()`,
    [business.id, isoDay(day.from), counted, expected, opening, rawMessage]
  );

  return [
    `*Cash check: ${day.label}*`,
    '',
    ...breakdown,
    `You counted: ${formatGHS(counted)}`,
    '',
    closeVerdict(counted, expected),
    counted !== expected && !startHint
      ? "A sale or expense may be missing or typed wrong. Fix it with UNDO, then send CLOSE again."
      : null,
    startHint,
  ]
    .filter((line) => line !== null)
    .join('\n');
};
