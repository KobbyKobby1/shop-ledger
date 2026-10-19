import { db } from '../../db/pool';
import { ageText, getBalance, listDebtorsWithAge } from '../../db/credit';
import { clearPromise } from '../../db/promises';
import { splitAmountFirst, parseAmount, formatGHS } from '../parser';
import { resolveCustomer } from '../names';
import { CommandHandler, afterRecord } from '../types';
import { handlePaidTo } from './payables';

/**
 * PAID <amount> | <customer>  -> records a repayment against what they owe
 *                                (also: "paid 50 kwame", "paid kwame 50")
 */
export const handlePaid: CommandHandler = async (business, rest, rawMessage, ctx) => {
  // "PAID TO Mama Ngozi 200" is you paying a supplier, not a customer paying you.
  if (/^to\s/i.test(rest.trim())) return handlePaidTo(business, rest, rawMessage, ctx);

  const [amountRaw, customerName] = splitAmountFirst(rest);
  const amount = amountRaw ? parseAmount(amountRaw) : null;

  if (amount === null || !customerName) {
    return `Couldn't read that. Format:\nPAID <customer> <amount>\ne.g. PAID Kwame 50`;
  }

  const resolved = await resolveCustomer(business.id, customerName, rawMessage, false);
  if ('reply' in resolved) return resolved.reply;
  const { customer } = resolved;
  if (!customer) {
    return `No customer named "${customerName}". Send OWED to see who owes you.`;
  }

  await ctx?.beforeSave?.();

  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO credit_payments (business_id, customer_id, amount, raw_message)
     VALUES ($1, $2, $3, $4)
     RETURNING id`,
    [business.id, customer.id, amount, rawMessage]
  );

  const balance = await getBalance(business.id, customer.id);
  if (balance <= 0) await clearPromise(customer.id);
  const text = [
    `Payment #${rows[0].id} recorded`,
    `${customer.name} paid ${formatGHS(amount)}`,
    balance > 0
      ? `Still owes: ${formatGHS(balance)}`
      : balance < 0
        ? `Paid ${formatGHS(-balance)} more than owed (kept as credit for next time)`
        : 'All paid up ✅',
  ].join('\n');
  return afterRecord(text, 'payment', rows[0].id);
};

/**
 * OWED             -> everyone who owes you, and the total
 * OWED <customer>  -> what one customer owes
 */
export const handleOwed: CommandHandler = async (business, rest, rawMessage) => {
  const name = rest.trim();

  if (name) {
    const resolved = await resolveCustomer(business.id, name, rawMessage, false);
    if ('reply' in resolved) return resolved.reply;
    const { customer } = resolved;
    if (!customer) return `No customer named "${name}".`;
    const balance = await getBalance(business.id, customer.id);
    return balance > 0 ? `${customer.name} owes ${formatGHS(balance)}` : `${customer.name} owes nothing.`;
  }

  // Longest-waiting first: the oldest debts are the ones that go bad.
  const debtors = await listDebtorsWithAge(business.id);
  if (debtors.length === 0) return 'Nobody owes you anything right now.';

  const total = debtors.reduce((sum, d) => sum + d.balance, 0);
  return [
    'Customers who owe you (oldest debt first):',
    ...debtors.map((d) => `${d.name} - ${formatGHS(d.balance)} · ${ageText(d.oldestUnpaidDays)}`),
    `Total: ${formatGHS(total)}`,
    '',
    'Send REMIND <name> for a ready-to-send reminder.',
  ].join('\n');
};
