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
import { DayRange, TIMEZONE, formatDay, formatRange, today } from '../commands/dates';
import { Summary, Transaction, moneyReceived, moneyPaidOut } from './summary';

const money = (n: number) => n.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const when = (d: Date) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    .format(d)
    .replace(',', '');

// Table columns: x position and width on an A4 page with 40pt margins.
const COLS = {
  date: { x: 40, w: 70 },
  ref: { x: 110, w: 40 },
  type: { x: 150, w: 75 },
  details: { x: 225, w: 235 },
  amount: { x: 460, w: 95 },
};

/**
 * A printable statement: business, period, totals, then every transaction.
 * ponytail: uses PDF's built-in Helvetica, which lacks some letters (e.g. Twi ɛ, ɔ);
 * embed a TTF font if names using them show up broken.
 */
export function statementPdf(businessName: string, range: DayRange, s: Summary, txns: Transaction[]): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: `${businessName} statement ${formatRange(range.from, range.to)}` } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  // Shop Ledger's mark, small, top right; the business name leads.
  if (SYMBOL) {
    doc.image(SYMBOL, 555 - 26, 36, { width: 26, height: 26 });
    doc.font('Helvetica-Bold').fontSize(7).fillColor('#121E42').text('Shop Ledger', 440, 64, { width: 115, align: 'right' }).fillColor('black');
    doc.x = 40; doc.y = 40;
  }
  doc.font('Helvetica-Bold').fontSize(18).text(businessName, 40, 40, { width: 380 });
  doc.font('Helvetica').fontSize(12).text(`Statement: ${formatRange(range.from, range.to)}`);
  doc.fontSize(9).fillColor('#666').text(`Generated ${formatDay(today())} · amounts in GHS`).fillColor('black');
  doc.moveDown();

  const totals: [string, number][] = [
    ['Sales', s.sales],
    ['  of which on credit', s.creditSales],
    ['Expenses', -s.expenses],
    ['  of which bought on credit', -s.creditExpenses],
    ['Sales minus expenses', s.sales - s.expenses],
    ['Credit repaid by customers', s.repayments],
    ['Money received', moneyReceived(s)],
    ['Paid to suppliers', -s.supplierPayments],
    ['Money paid out', -moneyPaidOut(s)],
  ];
  doc.fontSize(10);
  for (const [label, value] of totals) {
    const y = doc.y;
    doc.font(label.startsWith(' ') ? 'Helvetica' : 'Helvetica-Bold').text(label, 40, y, { width: 200 });
    doc.font('Helvetica').text(money(value), 240, y, { width: 100, align: 'right' });
  }
  doc.moveDown(1.5);

  const header = () => {
    const y = doc.y;
    doc.font('Helvetica-Bold').fontSize(9);
    doc.text('Date', COLS.date.x, y, { width: COLS.date.w });
    doc.text('Ref', COLS.ref.x, y, { width: COLS.ref.w });
    doc.text('Type', COLS.type.x, y, { width: COLS.type.w });
    doc.text('Details', COLS.details.x, y, { width: COLS.details.w });
    doc.text('Amount', COLS.amount.x, y, { width: COLS.amount.w, align: 'right' });
    doc.moveTo(40, doc.y + 2).lineTo(555, doc.y + 2).stroke();
    doc.moveDown(0.5);
    doc.font('Helvetica');
  };

  header();
  if (txns.length === 0) doc.text('No transactions in this period.', 40);
  for (const t of txns) {
    const h = Math.max(doc.heightOfString(t.details, { width: COLS.details.w }), 12);
    if (doc.y + h > doc.page.height - 50) {
      doc.addPage();
      header();
    }
    const y = doc.y;
    doc.text(when(t.at), COLS.date.x, y, { width: COLS.date.w });
    doc.text(t.ref, COLS.ref.x, y, { width: COLS.ref.w });
    doc.text(t.type, COLS.type.x, y, { width: COLS.type.w });
    doc.text(t.details, COLS.details.x, y, { width: COLS.details.w });
    doc.text(money(t.amount), COLS.amount.x, y, { width: COLS.amount.w, align: 'right' });
    doc.y = y + h + 3;
  }

  doc.end();
  return done;
}
