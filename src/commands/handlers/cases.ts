import { db } from '../../db/pool';
import { caseByCode, caseDetails, isCaseCode, recoveryOwed, RefundCase } from '../../payments/cases';
import { formatGHS } from '../parser';
import { CommandHandler, Reply } from '../types';

/**
 * CASES          -> this shop's refund cases for double payments, and what's
 *                   still being recovered from its next online payments
 * CASE R-7K2D9P  -> one case, with its history
 * A case appears here only once it's settled (refunded or kept): while the
 * customer is still choosing, the seller isn't involved.
 */
export const handleCase: CommandHandler = async (business, rest): Promise<string | Reply> => {
  const text = rest.trim();
  if (/^sent\s/i.test(text)) return 'Nothing to do: Shop Ledger now refunds double payments itself and deducts your share from your next online payments. Send CASES to see your cases.';
  if (isCaseCode(text)) {
    const c = await caseByCode(text);
    if (!c || c.business_id !== business.id || c.status === 'awaiting_customer') return `No case ${text.toUpperCase()} for your shop. Send CASES to see your cases.`;
    return caseDetails(c, false);
  }
  if (text) return 'Send CASES to see your refund cases, or CASE followed by the case number, e.g. CASE R-7K2D9P.';

  const { rows } = await db.query<RefundCase>(
    `SELECT * FROM refund_cases WHERE business_id = $1 AND status <> 'awaiting_customer' ORDER BY created_at DESC LIMIT 10`,
    [business.id]
  );
  if (!rows.length) return 'You have no refund cases. ✅';
  const owed = await recoveryOwed(business.id);
  const line = (c: RefundCase) => {
    const share = formatGHS(parseFloat(c.vendor_share));
    if (c.status === 'kept') return `${c.code}: customer kept it as a second order (no refund)`;
    if (c.status === 'escalated') return `${c.code}: being handled by Shop Ledger`;
    return `${c.code}: refunded; ${formatGHS(parseFloat(c.recovered))} of ${share} recovered`;
  };
  return {
    text: [
      'Refund cases (double payments):',
      ...rows.map(line),
      '',
      owed > 0 ? `Still to recover from your next online payments: ${formatGHS(owed)}.` : 'Nothing left to recover.',
    ].join('\n'),
    options: rows.slice(0, 10).map((c) => ({ id: `CASE ${c.code}`, title: c.code })),
  };
};
