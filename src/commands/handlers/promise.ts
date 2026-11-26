import { getBalance } from '../../db/credit';
import { setPromise } from '../../db/promises';
import { dayFromIso, formatShortDay, isoDay, parseFutureDay, today } from '../dates';
import { formatGHS } from '../parser';
import { resolveCustomer } from '../names';
import { CommandHandler } from '../types';

const USAGE = `Couldn't read that. e.g.
PROMISE Kwame friday
PROMISE Kwame 25/10
PROMISE Kwame tomorrow`;

/**
 * PROMISE <customer> <day>  -> when they said they'll pay. If the day passes
 * and they still owe, it shows under EXCEPTIONS as a broken promise, and
 * REMIND mentions the date.
 */
export const handlePromise: CommandHandler = async (business, rest, rawMessage) => {
  const words = rest.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return USAGE;

  // The day is the last one or two words ("friday", "25 oct", "next week").
  const now = today();
  let name = '';
  let day = null;
  for (const take of [2, 1]) {
    if (words.length <= take) continue;
    day = parseFutureDay(words.slice(-take).join(' '), now);
    if (day) {
      name = words.slice(0, -take).join(' ');
      break;
    }
  }
  if (!day || !name) return USAGE;

  const resolved = await resolveCustomer(business.id, name, rawMessage, false);
  if ('reply' in resolved) return resolved.reply;
  const { customer } = resolved;
  if (!customer) return `No customer named "${name}". Send OWED to see who owes you.`;

  const balance = await getBalance(business.id, customer.id);
  if (balance <= 0) return `${customer.name} doesn't owe you anything right now.`;

  await setPromise(business.id, customer.id, isoDay(day));
  return `Got it: ${customer.name} promised to pay *${formatGHS(balance)}* by ${formatShortDay(dayFromIso(isoDay(day)))}.\nI'll remind you 3 days before, the day before and on the day, with a button to send ${customer.name} a friendly reminder. If it hasn't come in by then, I'll flag it under Needs attention.`;
};
