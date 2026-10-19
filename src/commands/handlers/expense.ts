import { db } from '../../db/pool';
import { splitAmountFirst, parseAmount, formatGHS } from '../parser';
import { CommandHandler, afterRecord } from '../types';

/**
 * EXPENSE <amount> | <description>   (also: "e 80 gas refill", "e gas refill 80")
 */
export const handleExpense: CommandHandler = async (business, rest, rawMessage, ctx) => {
  const [amountRaw, ...descriptionParts] = splitAmountFirst(rest);
  const amount = amountRaw ? parseAmount(amountRaw) : null;
  // A comma inside the description ("gas, transport") splits it into fields; glue them back.
  const description = descriptionParts.filter(Boolean).join(', ');

  if (amount === null || !description) {
    return `Couldn't read that. Format:\nEXPENSE <amount> | <description>\ne.g. EXPENSE 80 | Gas refill`;
  }

  await ctx?.beforeSave?.();

  const { rows: inserted } = await db.query<{ id: string }>(
    `INSERT INTO expenses (business_id, description, amount, raw_message)
     VALUES ($1, $2, $3, $4)
     RETURNING id`,
    [business.id, description, amount, rawMessage]
  );

  const { rows } = await db.query<{ total: string }>(
    `SELECT COALESCE(SUM(amount), 0) AS total
     FROM expenses
     WHERE business_id = $1 AND voided_at IS NULL AND created_at::date = current_date`,
    [business.id]
  );
  const todayTotal = parseFloat(rows[0].total);

  return afterRecord(
    [
      `Expense #${inserted[0].id} recorded`,
      `${description} - ${formatGHS(amount)}`,
      `Today's expenses: ${formatGHS(todayTotal)}`,
    ].join('\n'),
    'expense',
    inserted[0].id
  );
};
