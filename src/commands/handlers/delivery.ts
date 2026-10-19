import { db } from '../../db/pool';
import { splitCommand, splitPipeArgs, parseAmount, formatGHS } from '../parser';
import { CommandHandler } from '../types';

const USAGE = `Couldn't read that. Format:\nDELIVERY | <customer> | <location> | <phone> | <amount>\ne.g. DELIVERY | Kwame | East Legon | 055XXXXXXX | GHS 40`;

/**
 * DELIVERY | <customer> | <location> | <phone> | <amount>   -> creates a pending delivery
 * DELIVERY DONE <id>                                         -> marks one completed
 */
export const handleDelivery: CommandHandler = async (business, rest, rawMessage, ctx) => {
  const { command: maybeDone, rest: afterDone } = splitCommand(rest);

  if (maybeDone === 'DONE') {
    const id = afterDone.trim().replace(/^#/, '');
    if (!/^\d+$/.test(id)) {
      return `Couldn't read that. Format:\nDELIVERY DONE <id>\ne.g. DELIVERY DONE 12`;
    }

    const { rows } = await db.query<{ customer_name: string }>(
      `UPDATE deliveries
       SET status = 'completed', completed_at = now()
       WHERE id = $1 AND business_id = $2 AND status = 'pending' AND voided_at IS NULL
       RETURNING customer_name`,
      [id, business.id]
    );
    if (rows[0]) return `Delivery #${id} (${rows[0].customer_name}) marked as completed.`;

    // Tapping "Mark delivered" twice shouldn't re-stamp the completion time.
    const { rows: existing } = await db.query(
      `SELECT 1 FROM deliveries WHERE id = $1 AND business_id = $2 AND voided_at IS NULL`,
      [id, business.id]
    );
    return existing[0] ? `Delivery #${id} was already marked as completed.` : `No delivery found with ID ${id}.`;
  }

  const [customerName, location, phone, amountRaw] = splitPipeArgs(rest);
  if (!customerName) return USAGE;

  const amount = amountRaw ? parseAmount(amountRaw) : null;
  if (amountRaw && amount === null) {
    return `Couldn't read the amount "${amountRaw}".\n${USAGE}`;
  }

  await ctx?.beforeSave?.();

  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO deliveries (business_id, customer_name, location, phone, amount, raw_message)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [business.id, customerName, location ?? null, phone ?? null, amount, rawMessage]
  );

  const { rows: pendingRows } = await db.query<{ count: string }>(
    `SELECT COUNT(*) FROM deliveries WHERE business_id = $1 AND status = 'pending' AND voided_at IS NULL`,
    [business.id]
  );

  const text = [
    `Delivery #${rows[0].id} recorded`,
    `Customer: ${customerName}`,
    location ? `Location: ${location}` : null,
    phone ? `Phone: ${phone}` : null,
    amount !== null ? `Amount: ${formatGHS(amount)}` : null,
    `Pending deliveries: ${pendingRows[0].count}`,
    `(Tap "Mark delivered" or reply "DELIVERY DONE ${rows[0].id}" once it's delivered)`,
  ]
    .filter(Boolean)
    .join('\n');

  return {
    text,
    options: [
      { id: `DELIVERY DONE ${rows[0].id}`, title: 'Mark delivered' },
      { id: `UNDO delivery ${rows[0].id}`, title: 'Undo' },
    ],
  };
};
