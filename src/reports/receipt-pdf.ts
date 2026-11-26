import PDFDocument from 'pdfkit';
import fs from 'fs';
import path from 'path';

// The Shop Ledger symbol (PNG; pdfkit can't draw SVG). Same folder from src/ and dist/.
const SYMBOL = (() => {
  try {
    return fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'brand', 'symbol-colour.png'));
  } catch {
    return null; // a missing file must never stop a statement or receipt
  }
})();
import { db } from '../db/pool';
import { TIMEZONE } from '../commands/dates';

export interface Receipt {
  shop: string;
  number: string; // the (first) sale id
  at: Date;
  lines: { what: string; amount: number }[];
  customer: string | null;
  method: string | null;
  reference: string | null; // Paystack reference, for link and shop-page payments
}

const money = (n: number) => `GHS ${n.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * A sale as a receipt. Sales paid together through a link or the shop page
 * (same "PAYLINK <code> <reference>" trail) come out as one receipt.
 */
export async function getReceipt(businessId: number, saleId: string): Promise<Receipt | null> {
  const { rows: first } = await db.query<{ raw_message: string }>(
    'SELECT raw_message FROM sales WHERE id = $1 AND business_id = $2 AND voided_at IS NULL',
    [saleId, businessId]
  );
  if (!first[0]) return null;
  const paylink = first[0].raw_message.match(/^PAYLINK (\S+) (\S+)$/);
  const { rows } = await db.query<{
    id: string; created_at: Date; product: string; size: string | null; quantity: string | null; amount: string;
    customer: string | null; payment: string | null; shop: string;
  }>(
    `SELECT s.id, s.created_at, COALESCE(p.name, s.product_name_raw) AS product, s.price_label AS size, s.quantity, s.amount,
            c.name AS customer, s.payment_method AS payment, b.name AS shop
     FROM sales s JOIN businesses b ON b.id = s.business_id
     LEFT JOIN products p ON p.id = s.product_id LEFT JOIN customers c ON c.id = s.customer_id
     WHERE s.business_id = $1 AND s.voided_at IS NULL AND ${paylink ? 's.raw_message = $2' : 's.id = $2'}
     ORDER BY s.id`,
    [businessId, paylink ? first[0].raw_message : saleId]
  );
  if (!rows.length) return null;
  return {
    shop: rows[0].shop,
    number: rows[0].id,
    at: rows[0].created_at,
    lines: rows.map((r) => {
      const qty = r.quantity === null ? 1 : parseFloat(r.quantity);
      return { what: `${qty !== 1 ? `${qty} × ` : ''}${r.product}${r.size ? ` (${r.size})` : ''}`, amount: parseFloat(r.amount) };
    }),
    customer: rows[0].customer,
    method: rows[0].payment,
    reference: paylink ? paylink[2] : null,
  };
}


const INK = '#121E42';
const SOFT = '#5B6478';
const RULE = '#E3E6EE';
const GREEN = '#047857';
const GREEN_L = '#E9F7F1';
const AMBER = '#92400E';
const AMBER_L = '#FEF3C7';

/**
 * The receipt the owner forwards to a customer: a narrow, phone-shaped page
 * with the shop's name large, a clear Paid / On credit label, what was bought,
 * the total and how it was paid. No internal ids beyond the receipt number.
 */
export function receiptPdf(r: Receipt): Promise<Buffer> {
  const W = 300;
  const M = 24;
  const paidBy = r.method && r.method.toLowerCase() !== 'credit';
  // Page height to fit: header and totals, one row per line, the details at the foot (a reference takes two lines).
  const H = 236 + r.lines.length * 22 + (r.reference ? 28 : 0) + (r.customer ? 14 : 0) + (paidBy ? 14 : 0);
  const doc = new PDFDocument({ size: [W, H], margin: M, info: { Title: `${r.shop} receipt ${r.number}`, Author: 'Shop Ledger' } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  const inner = W - 2 * M;
  const when = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIMEZONE, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(r.at);
  const rule = () => {
    const y = doc.y + 8;
    doc.moveTo(M, y).lineTo(W - M, y).lineWidth(0.75).strokeColor(RULE).stroke();
    doc.y = y + 12;
  };
  const credit = r.method?.toLowerCase() === 'credit';

  // The shop: a letter badge and its name.
  doc.roundedRect(M, M, 34, 34, 9).fillColor(INK).fill();
  doc.font('Helvetica-Bold').fontSize(16).fillColor('#FFFFFF').text((r.shop.trim()[0] ?? 'S').toUpperCase(), M, M + 10, { width: 34, align: 'center' });
  doc.fillColor(INK).fontSize(15).text(r.shop, M + 44, M + 2, { width: inner - 44 });
  doc.font('Helvetica').fontSize(8.5).fillColor(SOFT).text(`Receipt #${r.number} · ${when}`, M + 44, doc.y + 1, { width: inner - 44 });
  doc.y = Math.max(doc.y, M + 34);

  // Paid, or still to be paid.
  const label = credit ? 'ON CREDIT · TO BE PAID' : 'PAID';
  doc.font('Helvetica-Bold').fontSize(8.5);
  const lw = doc.widthOfString(label, { characterSpacing: 0.8 }) + 16;
  const ly = doc.y + 12;
  doc.roundedRect(M, ly, lw, 18, 9).fillColor(credit ? AMBER_L : GREEN_L).fill();
  doc.fillColor(credit ? AMBER : GREEN).text(label, M + 8, ly + 5, { characterSpacing: 0.8, lineBreak: false });
  doc.y = ly + 18;
  rule();

  doc.fontSize(10.5).fillColor(INK);
  for (const l of r.lines) {
    const y = doc.y;
    doc.font('Helvetica').text(l.what, M, y, { width: inner - 90 });
    const after = doc.y;
    doc.text(money(l.amount), W - M - 90, y, { width: 90, align: 'right' });
    doc.y = Math.max(after, doc.y) + 6;
  }
  rule();

  const total = r.lines.reduce((s, l) => s + l.amount, 0);
  const y = doc.y;
  doc.font('Helvetica-Bold').fontSize(11).fillColor(INK).text('Total', M, y + 5);
  doc.fontSize(18).text(money(total), M, y, { width: inner, align: 'right' });
  doc.y += 10;

  doc.font('Helvetica').fontSize(9.5).fillColor(SOFT);
  if (r.method && !credit) doc.text(`Paid by ${r.method}`, M);
  if (r.customer) doc.text(`Customer: ${r.customer}`, M);
  if (r.reference) doc.text(`Payment reference: ${r.reference}`, M);
  doc.moveDown(1.4).fillColor(INK).font('Helvetica-Bold').fontSize(10.5).text('Thank you!', M, doc.y, { width: inner, align: 'center' });
  // The shop is the star of its receipt; ours stays small at the foot.
  const foot = 'Recorded with Shop Ledger';
  doc.font('Helvetica').fontSize(7.5).fillColor(SOFT);
  const fw = doc.widthOfString(foot) + (SYMBOL ? 13 : 0);
  const fx = M + (inner - fw) / 2;
  const fy = doc.y + 4;
  if (SYMBOL) doc.image(SYMBOL, fx, fy - 1.5, { width: 10, height: 10 });
  doc.text(foot, fx + (SYMBOL ? 13 : 0), fy, { lineBreak: false });

  doc.end();
  return done;
}
