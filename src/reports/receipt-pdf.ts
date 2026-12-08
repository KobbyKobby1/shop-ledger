import PDFDocument from 'pdfkit';
import { BODY, BOLD, useFonts } from './fonts';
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
import { shopUrl } from '../payments/shop';

export interface Receipt {
  shop: string;
  number: string; // the (first) sale id
  at: Date;
  lines: { what: string; amount: number }[];
  customer: string | null;
  method: string | null;
  reference: string | null; // Paystack reference, for link and shop-page payments
  phone?: string | null; // the shop's WhatsApp number, so the customer can reach it again
  shopLink?: string | null; // the shop page, when it takes online orders
}

const money = (n: number) => `GHS ${n.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * A sale as a receipt. Sales paid together through a link or the shop page
 * (same "PAYLINK <code> <reference>" trail) come out as one receipt.
 */
/** A receipt by the shop's own sale number (the # owners see). */
export async function getReceipt(businessId: number, saleNo: string): Promise<Receipt | null> {
  const { rows: first } = await db.query<{ raw_message: string }>(
    'SELECT raw_message FROM sales WHERE number = $1 AND business_id = $2 AND voided_at IS NULL',
    [saleNo, businessId]
  );
  if (!first[0]) return null;
  const paylink = first[0].raw_message.match(/^PAYLINK (\S+) (\S+)$/);
  const { rows } = await db.query<{
    id: string; number: number; created_at: Date; product: string; size: string | null; quantity: string | null; amount: string;
    customer: string | null; payment: string | null; shop: string; phone: string; slug: string | null; subaccount: string | null;
  }>(
    `SELECT s.id, s.number, s.created_at, COALESCE(p.name, s.product_name_raw) AS product, s.price_label AS size, s.quantity, s.amount,
            c.name AS customer, s.payment_method AS payment, b.name AS shop, b.owner_whatsapp_number AS phone,
            b.slug, b.paystack_subaccount AS subaccount
     FROM sales s JOIN businesses b ON b.id = s.business_id
     LEFT JOIN products p ON p.id = s.product_id LEFT JOIN customers c ON c.id = s.customer_id
     WHERE s.business_id = $1 AND s.voided_at IS NULL AND ${paylink ? 's.raw_message = $2' : 's.number = $2'}
     ORDER BY s.id`,
    [businessId, paylink ? first[0].raw_message : saleNo]
  );
  if (!rows.length) return null;
  return {
    shop: rows[0].shop,
    number: String(rows[0].number),
    at: rows[0].created_at,
    lines: rows.map((r) => {
      const qty = r.quantity === null ? 1 : parseFloat(r.quantity);
      return { what: `${qty !== 1 ? `${qty} × ` : ''}${r.product}${r.size ? ` (${r.size})` : ''}`, amount: parseFloat(r.amount) };
    }),
    customer: rows[0].customer,
    method: rows[0].payment,
    reference: paylink ? paylink[2] : null,
    phone: rows[0].phone,
    shopLink: rows[0].slug && rows[0].subaccount ? shopUrl(rows[0].slug) : null,
  };
}


const INK = '#121E42';
const INK_SOFT = '#AEB6CC';
const GROUND = '#F3F5F9';
const SOFT = '#5B6478';
const RULE = '#D5DAE5';
const GREEN = '#047857';
const GREEN_L = '#E9F7F1';
const AMBER = '#92400E';
const AMBER_L = '#FEF3C7';

/** +233 24 123 4567 for Ghana numbers; other countries just get the plus. */
export function displayPhone(phone: string): string {
  const d = phone.replace(/\D/g, '');
  const gh = d.match(/^233(\d{2})(\d{3})(\d{4})$/);
  return gh ? `+233 ${gh[1]} ${gh[2]} ${gh[3]}` : `+${d}`;
}

const W = 300;
const M = 14; // page edge to card
const P = 16; // card edge to text

/**
 * The receipt the owner forwards to a customer: a narrow, phone-shaped page.
 * The shop's name sits on a dark band, the receipt on a white card below it
 * (what was bought, then the details as label and value, then the total),
 * and under the card how to order again. The page is drawn twice, first only
 * to measure, so it is exactly as tall as its content: long names wrap, they
 * never spill onto a second page.
 */
export async function receiptPdf(r: Receipt): Promise<Buffer> {
  const measured = draw(r, 2000, 0);
  return render(r, Math.ceil(measured.end + M + 8), measured.cardBottom);
}

function render(r: Receipt, H: number, cardBottom: number): Promise<Buffer> {
  const doc = newDoc(r, H);
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  layout(doc, r, H, cardBottom);
  doc.end();
  return done;
}

function draw(r: Receipt, H: number, cardBottom: number) {
  const doc = newDoc(r, H);
  doc.on('data', () => {});
  const out = layout(doc, r, H, cardBottom);
  doc.end();
  return out;
}

function newDoc(r: Receipt, H: number): PDFKit.PDFDocument {
  const doc = new PDFDocument({ size: [W, H], margin: 0, autoFirstPage: true, info: { Title: `${r.shop} receipt ${r.number}`, Author: 'Shop Ledger' } });
  useFonts(doc);
  return doc;
}

/** Lays the receipt out; with cardBottom 0 it only measures. Returns where the card and the page end. */
function layout(doc: PDFKit.PDFDocument, r: Receipt, H: number, cardBottom: number): { cardBottom: number; end: number } {
  const paint = cardBottom > 0;
  const credit = r.method?.toLowerCase() === 'credit';
  const cardX = M;
  const cardW = W - 2 * M;
  const x = cardX + P;
  const inner = cardW - 2 * P;
  const when = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIMEZONE, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
  }).format(r.at);

  // The band: the shop's letter and name. Measured first, so it fits the name.
  const nameX = M + 46;
  const nameW = W - nameX - M;
  doc.font(BOLD).fontSize(15);
  const nameH = doc.heightOfString(r.shop, { width: nameW });
  const bandH = Math.max(96, 26 + nameH + 16 + 34);
  if (paint) {
    doc.rect(0, 0, W, H).fillColor(GROUND).fill();
    doc.rect(0, 0, W, bandH).fillColor(INK).fill();
    doc.roundedRect(M, 24, 36, 36, 10).fillColor('#FFFFFF').fill();
    doc.font(BOLD).fontSize(17).fillColor(INK).text(initial(r.shop), M, 34, { width: 36, align: 'center', lineBreak: false });
    doc.font(BOLD).fontSize(15).fillColor('#FFFFFF').text(r.shop, nameX, 26, { width: nameW });
    doc.font(BODY).fontSize(9).fillColor(INK_SOFT).text('Receipt', nameX, 26 + nameH + 2, { width: nameW });
  }

  // The card overlaps the band a little.
  const cardTop = bandH - 30;
  if (paint) doc.roundedRect(cardX, cardTop, cardW, cardBottom - cardTop, 12).fillColor('#FFFFFF').fill();
  let y = cardTop + P + 2;

  // Paid, or still to be paid.
  const label = credit ? 'On credit, not yet paid' : 'Paid';
  doc.font(BOLD).fontSize(9);
  const lw = doc.widthOfString(label) + 18;
  if (paint) {
    doc.roundedRect(x, y, lw, 19, 9.5).fillColor(credit ? AMBER_L : GREEN_L).fill();
    doc.fillColor(credit ? AMBER : GREEN).text(label, x + 9, y + 5, { lineBreak: false });
  }
  y += 19 + 14;

  // What was bought.
  const amountW = 84;
  doc.font(BODY).fontSize(10.5);
  for (const l of r.lines) {
    const h = doc.heightOfString(l.what, { width: inner - amountW - 8 });
    if (paint) {
      doc.fillColor(INK).text(l.what, x, y, { width: inner - amountW - 8 });
      doc.text(money(l.amount), x + inner - amountW, y, { width: amountW, align: 'right' });
    }
    y += h + 7;
  }
  y = dashed(doc, paint, x, inner, y + 2);

  // The details, label and value, the way bank receipts set them out.
  const rows: [string, string][] = [['Date', when], ['Receipt no.', `#${r.number}`]];
  if (r.method && !credit) rows.push(['Paid by', r.method]);
  if (r.customer) rows.push(['Customer', r.customer]);
  if (r.reference) rows.push(['Reference', r.reference]);
  const labelW = 72;
  doc.fontSize(9.5);
  for (const [k, v] of rows) {
    const h = Math.max(doc.heightOfString(v, { width: inner - labelW }), 12);
    if (paint) {
      doc.font(BODY).fillColor(SOFT).text(k, x, y, { width: labelW, lineBreak: false });
      doc.fillColor(INK).text(v, x + labelW, y, { width: inner - labelW, align: 'right' });
    }
    y += h + 6;
  }
  y = dashed(doc, paint, x, inner, y + 2);

  // The total.
  const total = r.lines.reduce((s, l) => s + l.amount, 0);
  if (paint) {
    doc.font(BODY).fontSize(10.5).fillColor(SOFT).text(credit ? 'Total due' : 'Total', x, y + 6, { lineBreak: false });
    doc.font(BOLD).fontSize(18).fillColor(INK).text(money(total), x, y, { width: inner, align: 'right' });
  }
  y += 24 + P;
  const bottom = y;

  // Under the card: how to come back. The shop is the star; ours stays small.
  y += 16;
  const centre = (text: string, font: string, size: number, colour: string, link?: string) => {
    doc.font(font).fontSize(size);
    const h = doc.heightOfString(text, { width: W - 2 * M, align: 'center' });
    if (paint) doc.fillColor(colour).text(text, M, y, { width: W - 2 * M, align: 'center', link, underline: Boolean(link) });
    y += h + 3;
  };
  centre('Thank you!', BOLD, 10.5, INK);
  if (r.shopLink) centre(`Order again: ${r.shopLink.replace(/^https?:\/\//, '')}`, BODY, 9, GREEN, r.shopLink);
  if (r.phone) centre(`WhatsApp ${displayPhone(r.phone)}`, BODY, 9, SOFT, `https://wa.me/${r.phone.replace(/\D/g, '')}`);
  y += 8;
  const foot = 'Recorded with Shop Ledger';
  doc.font(BODY).fontSize(7.5);
  if (paint) {
    const fw = doc.widthOfString(foot) + (SYMBOL ? 13 : 0);
    const fx = (W - fw) / 2;
    if (SYMBOL) doc.image(SYMBOL, fx, y - 1.5, { width: 10, height: 10 });
    doc.fillColor(SOFT).text(foot, fx + (SYMBOL ? 13 : 0), y, { lineBreak: false });
  }
  y += 10;
  return { cardBottom: bottom, end: y };
}

/** A dashed line across the card, like the tear line on a paper receipt. */
function dashed(doc: PDFKit.PDFDocument, paint: boolean, x: number, w: number, y: number): number {
  if (paint) doc.moveTo(x, y).lineTo(x + w, y).lineWidth(0.75).dash(3, { space: 3 }).strokeColor(RULE).stroke().undash();
  return y + 14;
}

const initial = (name: string) => (Array.from(name.trim())[0] ?? 'S').toUpperCase();
