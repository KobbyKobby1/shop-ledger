import { db } from '../../db/pool';
import { caseByCode, caseDetails, isCaseCode, logEvent, refundFee, resolveCase, RefundCase } from '../../payments/cases';
import { refundTransaction } from '../../payments/paystack';
import { formatGHS, internationalPhone } from '../parser';
import { Reply } from '../types';

const USAGE = `Staff commands:
STAFF CASES (open cases, oldest first)
STAFF CASE R-7K2D9P (full history and references)
STAFF REFUNDFEE R-7K2D9P (refund our service fee)
STAFF REFUND R-7K2D9P (refund the whole extra payment through Paystack)
STAFF RESOLVE R-7K2D9P <what was done>
STAFF PAUSE 0551234567 / STAFF UNPAUSE 0551234567 (a seller's payment links and shop page)`;

/**
 * Commands for Shop Ledger staff (numbers in STAFF_WHATSAPP), handled before
 * any shop lookup, so a staff number needn't be a shop. Everything a staff
 * member does is written into the case's history.
 */
export async function handleStaff(rest: string): Promise<string | Reply> {
  const [verb = '', arg = '', ...more] = rest.trim().split(/\s+/);
  const command = verb.toUpperCase();
  const withCase = async (fn: (c: RefundCase) => Promise<string | Reply>) => {
    if (!isCaseCode(arg)) return `Which case? e.g. STAFF ${command} R-7K2D9P`;
    const c = await caseByCode(arg);
    return c ? fn(c) : `No case ${arg.toUpperCase()}.`;
  };

  if (command === 'CASES') {
    const { rows } = await db.query<RefundCase & { shop: string }>(
      `SELECT c.*, b.name AS shop FROM refund_cases c JOIN businesses b ON b.id = c.business_id
       WHERE c.status IN ('awaiting_vendor', 'vendor_sent', 'escalated') ORDER BY (c.status = 'escalated') DESC, c.created_at LIMIT 30`
    );
    if (!rows.length) return 'No open refund cases. ✅';
    const age = (d: Date) => `${Math.floor((Date.now() - new Date(d).getTime()) / 86_400_000)}d`;
    return {
      text: rows.map((c) => `${c.code} · ${c.status} · ${age(c.created_at)} · ${c.shop} · ${formatGHS(parseFloat(c.vendor_share))}`).join('\n'),
      options: rows.slice(0, 10).map((c) => ({ id: `STAFF CASE ${c.code}`, title: c.code, description: `${c.status}, ${c.shop}`.slice(0, 72) })),
    };
  }
  if (command === 'CASE') {
    return withCase(async (c) => ({
      text: `${await caseDetails(c, true)}\n\nShop: ${(c as RefundCase & { shop: string }).shop}, +${(c as RefundCase & { owner_phone: string }).owner_phone}`,
      options: [
        { id: `STAFF REFUNDFEE ${c.code}`, title: 'Refund our fee' },
        { id: `STAFF RESOLVE ${c.code} checked by staff`, title: 'Resolve' },
      ],
    }));
  }
  if (command === 'REFUNDFEE') {
    return withCase(async (c) => {
      const ok = await refundFee(c, 'staff');
      return ok ? `Service fee ${formatGHS(parseFloat(c.fee))} for case ${c.code} refunded (or already was).` : `The fee refund failed; see the case history (STAFF CASE ${c.code}).`;
    });
  }
  if (command === 'REFUND') {
    // The whole extra payment back to the customer. Whose Paystack balance a
    // split refund comes from isn't documented, so this is a staff decision.
    return withCase(async (c) => {
      try {
        await refundTransaction(c.payment_reference);
        await db.query(`UPDATE refund_cases SET fee_refunded_at = COALESCE(fee_refunded_at, now()) WHERE id = $1`, [c.id]);
        await logEvent(c.id, 'staff', `Whole extra payment of ${formatGHS(parseFloat(c.total))} refunded to the customer through Paystack.`);
        await resolveCase(c, 'staff', 'refunded in full by staff');
        return `Case ${c.code}: ${formatGHS(parseFloat(c.total))} refunded in full through Paystack and the case is resolved. Recover ${formatGHS(parseFloat(c.vendor_share))} from the seller if they keep it.`;
      } catch (err) {
        await logEvent(c.id, 'staff', `Full refund failed: ${String(err).slice(0, 200)}`);
        return `The refund failed: ${String(err).slice(0, 200)}`;
      }
    });
  }
  if (command === 'RESOLVE') {
    return withCase(async (c) => {
      const note = more.join(' ').trim() || 'resolved by staff';
      await resolveCase(c, 'staff', note);
      const after = await caseByCode(c.code);
      return `Case ${c.code} resolved. ${after?.fee_refunded_at ? 'Our service fee has been refunded to the customer.' : `Our service fee (${formatGHS(parseFloat(c.fee))}) could NOT be refunded automatically: refund it in the Paystack dashboard, or try STAFF REFUNDFEE ${c.code}.`}`;
    });
  }
  if (command === 'PAUSE' || command === 'UNPAUSE') {
    const phone = internationalPhone(arg);
    if (!phone) return `Which seller? e.g. STAFF ${command} 0551234567`;
    const { rows } = await db.query<{ name: string }>(
      'UPDATE businesses SET payments_paused = $2 WHERE owner_whatsapp_number = $1 RETURNING name',
      [phone, command === 'PAUSE']
    );
    if (!rows[0]) return `No shop with the number +${phone}.`;
    return command === 'PAUSE'
      ? `${rows[0].name}: payment links and shop page paused. Their records still work. Send STAFF UNPAUSE ${arg} to restore.`
      : `${rows[0].name}: payment links and shop page restored.`;
  }
  return USAGE;
}
