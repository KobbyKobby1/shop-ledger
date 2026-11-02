import { db } from '../../db/pool';
import { caseByCode, caseDetails, isCaseCode, refundCase, resolveCase, RefundCase } from '../../payments/cases';
import { formatGHS, internationalPhone } from '../parser';
import { Reply } from '../types';

const USAGE = `Staff commands:
STAFF CASES (open cases, oldest first)
STAFF CASE R-7K2D9P (full history and references)
STAFF REFUND R-7K2D9P (refund the second payment now, through Paystack)
STAFF RESOLVE R-7K2D9P <what was done> (e.g. refunded in the Paystack dashboard)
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
       WHERE c.status IN ('awaiting_customer', 'refunding', 'escalated', 'refunded', 'awaiting_vendor', 'vendor_sent') ORDER BY (c.status = 'escalated') DESC, c.created_at LIMIT 30`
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
        { id: `STAFF REFUND ${c.code}`, title: 'Refund now' },
        { id: `STAFF RESOLVE ${c.code} checked by staff`, title: 'Resolve' },
      ],
    }));
  }
  if (command === 'REFUND') {
    // From Shop Ledger's Paystack balance; recovered from the seller's next online payments.
    return withCase(async (c) => {
      const r = await refundCase(c, 'staff');
      return r.ok ? `Case ${c.code}: ${formatGHS(parseFloat(c.total))} refunded to the customer. ${formatGHS(parseFloat(c.vendor_share))} will be recovered from the seller's next online payments.` : `Case ${c.code}: ${r.message}`;
    });
  }
  if (command === 'RESOLVE') {
    return withCase(async (c) => {
      const note = more.join(' ').trim() || 'resolved by staff';
      return (await resolveCase(c, note)) ? `Case ${c.code} closed: ${note}` : `Case ${c.code} was already closed.`;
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
