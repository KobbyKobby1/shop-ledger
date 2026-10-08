import { db } from '../../db/pool';
import { getSupplierBalance, listCreditors } from '../../db/credit';
import { splitAmountFirst, parseAmount, formatGHS } from '../parser';
import { resolveSupplier } from '../names';
import { CommandHandler, afterRecord } from '../types';

// "mama ngozi 500 for flour" -> "mama ngozi 500 | flour"; a leading "to" is dropped.
const tidy = (rest: string) => rest.trim().replace(/^to\s+/i, '').replace(/\s+for\s+/i, ' | ');

/**
 * OWE <supplier> <amount> [| what for]  -> you bought on credit; you now owe them
 *   e.g. OWE Mama Ngozi 500 | flour, owe mama ngozi 500 for flour
 * Recorded as an expense on credit (a "bill"), so it counts in expenses now
 * and in what you owe until you pay it with PAID TO.
 */
export const handleOwe: CommandHandler = async (business, rest, rawMessage, ctx) => {
  const [amountRaw, supplierName, ...what] = splitAmountFirst(tidy(rest));
  const amount = amountRaw ? parseAmount(amountRaw) : null;
  if (amount === null || !supplierName) {
    return `Couldn't read that. Format:\nOWE <supplier> <amount> | <what for>\ne.g. OWE Mama Ngozi 500 | flour`;
  }

  const resolved = await resolveSupplier(business.id, supplierName, rawMessage, true);
  if ('reply' in resolved) return resolved.reply;
  const supplier = resolved.supplier!;
  const description = what.filter(Boolean).join(', ') || 'Bought on credit';

  await ctx?.beforeSave?.();

  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO expenses (business_id, description, amount, supplier_id, on_credit, raw_message)
     VALUES ($1, $2, $3, $4, true, $5)
     RETURNING id`,
    [business.id, description, amount, supplier.id, rawMessage]
  );
  const balance = await getSupplierBalance(business.id, supplier.id);

  return afterRecord(
    [
      `Bill #${rows[0].id} recorded`,
      `You owe ${supplier.name} ${formatGHS(amount)} (${description})`,
      `Total you owe ${supplier.name}: ${formatGHS(balance)}`,
    ].join('\n'),
    'bill',
    rows[0].id
  );
};

/**
 * PAID TO <supplier> <amount>  -> you paid a supplier back (also "paidto ...")
 * Reached from PAID when the text starts with "to".
 */
export const handlePaidTo: CommandHandler = async (business, rest, rawMessage, ctx) => {
  const [amountRaw, supplierName] = splitAmountFirst(tidy(rest));
  const amount = amountRaw ? parseAmount(amountRaw) : null;
  if (amount === null || !supplierName) {
    return `Couldn't read that. Format:\nPAID TO <supplier> <amount>\ne.g. PAID TO Mama Ngozi 200`;
  }

  const resolved = await resolveSupplier(business.id, supplierName, rawMessage, false);
  if ('reply' in resolved) return resolved.reply;
  const { supplier } = resolved;
  if (!supplier) return `You don't owe anyone called "${supplierName}". Send OWING to see who you owe.`;

  await ctx?.beforeSave?.();

  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO supplier_payments (business_id, supplier_id, amount, raw_message)
     VALUES ($1, $2, $3, $4)
     RETURNING id`,
    [business.id, supplier.id, amount, rawMessage]
  );
  const balance = await getSupplierBalance(business.id, supplier.id);

  return afterRecord(
    [
      `Payment #${rows[0].id} recorded`,
      `You paid ${supplier.name} ${formatGHS(amount)}`,
      balance > 0
        ? `You still owe ${supplier.name}: ${formatGHS(balance)}`
        : balance < 0
          ? `You've paid ${formatGHS(-balance)} more than you owed (counts toward your next bill)`
          : `All paid up with ${supplier.name} ✅`,
    ].join('\n'),
    'payout',
    rows[0].id
  );
};

/**
 * OWING             -> every supplier you owe, and the total
 * OWING <supplier>  -> what you owe one supplier
 */
export const handleOwing: CommandHandler = async (business, rest, rawMessage) => {
  const name = rest.trim();

  if (name) {
    const resolved = await resolveSupplier(business.id, name, rawMessage, false);
    if ('reply' in resolved) return resolved.reply;
    const { supplier } = resolved;
    if (!supplier) return `No supplier named "${name}".`;
    const balance = await getSupplierBalance(business.id, supplier.id);
    return balance > 0 ? `You owe ${supplier.name} ${formatGHS(balance)}` : `You owe ${supplier.name} nothing.`;
  }

  const creditors = await listCreditors(business.id);
  if (creditors.length === 0) return "You don't owe any suppliers right now.";
  const total = creditors.reduce((sum, c) => sum + c.balance, 0);
  return [
    'Suppliers you owe:',
    ...creditors.map((c) => `${c.name} - ${formatGHS(c.balance)}`),
    `Total: ${formatGHS(total)}`,
  ].join('\n');
};
