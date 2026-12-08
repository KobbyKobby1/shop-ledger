import { db } from '../../db/pool';
import { getReceipt, receiptPdf } from '../../reports/receipt-pdf';
import { CommandHandler, Reply } from '../types';

/**
 * RECEIPT <sale id>  -> a PDF receipt to forward to the customer
 * RECEIPT            -> for your latest sale
 */
export const handleReceipt: CommandHandler = async (business, rest): Promise<Reply | string> => {
  let id = rest.trim().replace(/^(sale\s*)?#?/i, '');
  if (!id) {
    const { rows } = await db.query<{ id: string }>(
      'SELECT number::text AS id FROM sales WHERE business_id = $1 AND voided_at IS NULL ORDER BY created_at DESC, id DESC LIMIT 1',
      [business.id]
    );
    if (!rows[0]) return 'No sales yet. Record one, then send RECEIPT.';
    id = rows[0].id;
  }
  if (!/^\d+$/.test(id)) return 'Which sale? e.g. RECEIPT 231 (the number from "Sale #231 recorded")';

  const receipt = await getReceipt(business.id, id);
  if (!receipt) return `No sale #${id}. It may have been undone.`;
  return {
    text: `Receipt for sale #${receipt.number}. Forward the file below to your customer.`,
    document: { filename: `receipt-${receipt.number}.pdf`, data: await receiptPdf(receipt), caption: `${receipt.shop} receipt #${receipt.number}` },
  };
};
