import crypto from 'crypto';
import { db } from '../../db/pool';
import { recoveryOwed } from '../../payments/cases';
import { formatGHS } from '../parser';
import { CommandHandler, Reply } from '../types';

// How long the [Yes, delete everything] button works after DELETE ACCOUNT.
const CONFIRM_MINUTES = 10;

/**
 * DELETE ACCOUNT              -> explains what will go, offers EXPORT ALL, and
 *     a confirm button carrying a one-time code (so an old or forwarded
 *     message can't delete anything)
 * DELETE ACCOUNT CONFIRM <code> -> deletes the shop and every record in it
 * Every table hangs off businesses with ON DELETE CASCADE, so one DELETE
 * removes sales, customers, debts, links, schedules... together.
 */
export const handleDelete: CommandHandler = async (business, rest): Promise<string | Reply> => {
  const m = rest.trim().match(/^account(?:\s+confirm\s+(\w+))?$/i);
  if (!m) return 'To remove one record, send UNDO (or tap Undo under it). To close your Shop Ledger account and delete everything, send DELETE ACCOUNT.';
  const phone = business.owner_whatsapp_number;

  // Not while a double payment is being settled, or a refund Shop Ledger paid
  // for this shop is still being recovered.
  const { rows: open } = await db.query<{ code: string }>(
    `SELECT code FROM refund_cases WHERE business_id = $1 AND status IN ('awaiting_customer', 'escalated', 'awaiting_vendor', 'vendor_sent')`,
    [business.id]
  );
  const owed = await recoveryOwed(business.id);
  if (open.length || owed > 0) {
    return `Your account can't be deleted yet: ${owed > 0 ? `${formatGHS(owed)} of a refund Shop Ledger paid for you is still to be recovered` : `a refund case is still open (${open.map((o) => o.code).join(', ')})`}. Send CASES for details, or SUPPORT to talk to us.`;
  }

  if (!m[1]) {
    const code = crypto.randomBytes(4).toString('hex');
    await db.query(
      `INSERT INTO conversation_state (phone, kind, ref_id, expires_at) VALUES ($1, 'delete', $2, now() + make_interval(mins => $3))
       ON CONFLICT (phone) DO UPDATE SET kind = EXCLUDED.kind, ref_id = EXCLUDED.ref_id, expires_at = EXCLUDED.expires_at`,
      [phone, code, CONFIRM_MINUTES]
    );
    return {
      text: [
        `⚠️ This deletes ${business.name} from Shop Ledger: every sale, expense, customer, debt, price, stock count, payment link and your shop page. It can't be undone.`,
        '',
        'Want a copy first? Send EXPORT ALL for a spreadsheet of everything, or STATEMENT for a PDF.',
        '',
        `To go ahead, tap the button below within ${CONFIRM_MINUTES} minutes.`,
      ].join('\n'),
      options: [
        { id: `DELETE ACCOUNT CONFIRM ${code}`, title: 'Yes, delete everything' },
        { id: 'EXPORT ALL', title: 'Export first' },
      ],
    };
  }

  const { rowCount } = await db.query(
    `DELETE FROM conversation_state WHERE phone = $1 AND kind = 'delete' AND ref_id = $2 AND expires_at > now()`,
    [phone, m[1]]
  );
  if (!rowCount) return 'That confirmation has expired. Send DELETE ACCOUNT again if you still want to delete your account.';

  await db.query('DELETE FROM businesses WHERE id = $1', [business.id]);
  return `Done. ${business.name} and all its records have been deleted from Shop Ledger. Payments already made stay in Paystack's own records, as the law requires.\n\nThank you for using Shop Ledger. If you ever want to start again, just send hi.`;
};
