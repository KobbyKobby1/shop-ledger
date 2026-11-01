import { db } from '../../db/pool';
import { caseByCode, caseDetails, helpUrl, isCaseCode, vendorSent, RefundCase } from '../../payments/cases';
import { formatGHS } from '../parser';
import { CommandHandler, Reply } from '../types';

/**
 * CASES               -> this shop's refund cases that are still open
 * CASE R-7K2D9P       -> one case, with its full history
 * CASE SENT R-7K2D9P  -> (the "Refund sent" button) the seller has returned the money
 */
export const handleCase: CommandHandler = async (business, rest): Promise<string | Reply> => {
  const text = rest.trim();
  const sent = text.match(/^sent\s+(\S+)$/i);
  if (sent) {
    const c = await vendorSent(business.id, sent[1]);
    if (!c) return `No open case ${sent[1].toUpperCase()} for your shop. Send CASES to see your cases.`;
    return [
      `Thank you. Case ${c.code}: we've recorded that you sent ${formatGHS(parseFloat(c.vendor_share))} back to ${c.customer_name ?? 'the customer'}.`,
      `We'll ask the customer to confirm, and refund them our service fee. The case closes by itself if they raise no problem within 7 days.`,
    ].join('\n');
  }
  if (isCaseCode(text)) {
    const c = await caseByCode(text);
    if (!c || c.business_id !== business.id) return `No case ${text.toUpperCase()} for your shop. Send CASES to see your cases.`;
    const open = c.status === 'awaiting_vendor' || c.status === 'escalated';
    return {
      text: `${await caseDetails(c, false)}\n\nThe customer can follow this case at ${helpUrl()}.`,
      options: open ? [{ id: `CASE SENT ${c.code}`, title: 'Refund sent' }] : undefined,
    };
  }
  if (text) return 'Send CASES to see your refund cases, or CASE followed by the case number, e.g. CASE R-7K2D9P.';

  const { rows } = await db.query<RefundCase>(
    `SELECT * FROM refund_cases WHERE business_id = $1 AND status IN ('awaiting_vendor', 'vendor_sent', 'escalated') ORDER BY created_at`,
    [business.id]
  );
  if (!rows.length) return 'You have no open refund cases. ✅';
  return {
    text: `Open refund cases:\n${rows
      .map((c) => `${c.code}: return ${formatGHS(parseFloat(c.vendor_share))} to ${c.customer_name ?? 'customer'} (+${c.customer_phone}), ${c.status === 'vendor_sent' ? 'marked as sent' : c.status === 'escalated' ? 'with Shop Ledger staff' : 'waiting for you'}`)
      .join('\n')}`,
    options: rows.slice(0, 10).map((c) => ({ id: `CASE ${c.code}`, title: c.code, description: `Return ${formatGHS(parseFloat(c.vendor_share))}` })),
  };
};
