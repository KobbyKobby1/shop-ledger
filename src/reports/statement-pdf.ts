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

const INK = '#121E42';
const SOFT = '#5B6478';
const RULE = '#E3E6EE';
const TINT = '#F5F6F8';
const GREEN = '#047857';
const RED = '#B42318';

const money = (n: number) => n.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const when = (d: Date) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
    .format(d)
    .replace(',', '');
/** "0244 000 002" from a stored 233… number; others as +digits. */
const phone = (p: string | null) => {
  if (!p) return '';
  const local = p.startsWith('233') ? `0${p.slice(3)}` : `+${p}`;
  return local.length === 10 ? `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}` : local;
};

// A4 with 40pt margins: 515pt of usable width.
const L = 40;
const R = 555;
const W = R - L;
// Transaction table columns.
const COLS = {
  date: { x: L + 8, w: 78 },
  ref: { x: L + 88, w: 38 },
  type: { x: L + 128, w: 82 },
  details: { x: L + 212, w: 200 },
  amount: { x: R - 96, w: 88 },
};

/**
 * A printable statement a seller can hand to a bank or loan officer: the
 * business and period up top, the key figures in boxes, who owes them, then
 * every transaction in a shaded table, with page numbers.
 * ponytail: uses PDF's built-in Helvetica, which lacks some letters (e.g. Twi ɛ, ɔ);
 * embed a TTF font if names using them show up broken.
 */
export function statementPdf(businessName: string, range: DayRange, s: Summary, txns: Transaction[]): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margin: L,
    bufferPages: true, // page numbers are written at the end
    info: { Title: `${businessName} statement ${formatRange(range.from, range.to)}`, Author: 'Shop Ledger' },
  });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  const bottom = () => doc.page.height - 60;

  // --- Header: the business leads; our mark sits small on the right.
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(22).text(businessName, L, 40, { width: 360 });
  doc.font('Helvetica').fontSize(12).fillColor(INK).text(`Statement · ${formatRange(range.from, range.to)}`, L, doc.y + 2);
  doc.fontSize(9).fillColor(SOFT).text(`Prepared ${formatDay(today())} · all amounts in GHS`, L, doc.y + 2);
  if (SYMBOL) doc.image(SYMBOL, R - 30, 40, { width: 30, height: 30 });
  doc.font('Helvetica-Bold').fontSize(8).fillColor(INK).text('Shop Ledger', R - 120, 74, { width: 120, align: 'right' });
  let y = Math.max(doc.y, 92) + 14;
  doc.moveTo(L, y).lineTo(R, y).lineWidth(1).strokeColor(RULE).stroke();
  y += 16;

  // --- Key figures: six boxes in two rows.
  const tiles: [string, number, string?][] = [
    ['Sales', s.sales, s.creditSales > 0 ? `${money(s.creditSales)} on credit` : `${s.salesCount} ${s.salesCount === 1 ? 'sale' : 'sales'}`],
    ['Expenses', s.expenses, s.creditExpenses > 0 ? `${money(s.creditExpenses)} on credit` : `${s.expensesCount} ${s.expensesCount === 1 ? 'expense' : 'expenses'}`],
    ['Sales minus expenses', s.sales - s.expenses],
    ['Money in', moneyReceived(s), s.repayments > 0 ? `incl. ${money(s.repayments)} debts repaid` : undefined],
    ['Money out', moneyPaidOut(s), s.supplierPayments > 0 ? `incl. ${money(s.supplierPayments)} to suppliers` : undefined],
    ['Owed to you now', s.owedNow, s.debtors.length ? `${s.debtors.length} ${s.debtors.length === 1 ? 'customer' : 'customers'}` : 'nobody'],
  ];
  const gap = 10;
  const tw = (W - 2 * gap) / 3;
  const th = 62;
  tiles.forEach(([label, value, note], i) => {
    const x = L + (i % 3) * (tw + gap);
    const ty = y + Math.floor(i / 3) * (th + gap);
    doc.roundedRect(x, ty, tw, th, 8).fillColor(i === 2 ? INK : TINT).fill();
    const on = i === 2 ? '#FFFFFF' : INK;
    doc.font('Helvetica').fontSize(8.5).fillColor(i === 2 ? '#C9D1EC' : SOFT).text(label.toUpperCase(), x + 12, ty + 11, { width: tw - 24, characterSpacing: 0.4 });
    doc.font('Helvetica-Bold').fontSize(16).fillColor(value < 0 && i === 2 ? '#FCA5A5' : on).text(money(value), x + 12, ty + 25, { width: tw - 24 });
    if (note) doc.font('Helvetica').fontSize(8).fillColor(i === 2 ? '#C9D1EC' : SOFT).text(note, x + 12, ty + 45, { width: tw - 24 });
  });
  y += 2 * th + gap + 26;

  const heading = (text: string) => {
    if (y + 60 > bottom()) {
      doc.addPage();
      y = 50;
    }
    doc.font('Helvetica-Bold').fontSize(12).fillColor(INK).text(text, L, y);
    y = doc.y + 8;
  };

  // --- Who owes you: names, numbers and how much, longest waiting first.
  if (s.debtors.length) {
    heading('Who owes you');
    for (const d of s.debtors) {
      if (y + 18 > bottom()) {
        doc.addPage();
        y = 50;
      }
      doc.font('Helvetica').fontSize(9.5).fillColor(INK).text(d.name, L + 8, y, { width: 200 });
      doc.fillColor(SOFT).text(phone(d.phone), L + 215, y, { width: 110 });
      doc.text(d.oldestUnpaidDays === 0 ? 'since today' : `${d.oldestUnpaidDays} ${d.oldestUnpaidDays === 1 ? 'day' : 'days'}`, L + 330, y, { width: 80 });
      doc.font('Helvetica-Bold').fillColor(INK).text(money(d.balance), R - 96, y, { width: 88, align: 'right' });
      y += 16;
      doc.moveTo(L, y - 3).lineTo(R, y - 3).lineWidth(0.5).strokeColor(RULE).stroke();
    }
    y += 18;
  }

  // --- Every transaction.
  heading(`Transactions (${txns.length})`);
  const tableHeader = () => {
    doc.rect(L, y, W, 20).fillColor(INK).fill();
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#FFFFFF');
    doc.text('DATE', COLS.date.x, y + 6, { width: COLS.date.w });
    doc.text('REF', COLS.ref.x, y + 6, { width: COLS.ref.w });
    doc.text('TYPE', COLS.type.x, y + 6, { width: COLS.type.w });
    doc.text('DETAILS', COLS.details.x, y + 6, { width: COLS.details.w });
    doc.text('AMOUNT', COLS.amount.x, y + 6, { width: COLS.amount.w, align: 'right' });
    y += 20;
  };
  tableHeader();
  if (txns.length === 0) {
    doc.font('Helvetica').fontSize(9.5).fillColor(SOFT).text('No transactions in this period.', L + 8, y + 8);
  }
  doc.font('Helvetica').fontSize(9);
  txns.forEach((t, i) => {
    const h = Math.max(doc.heightOfString(t.details, { width: COLS.details.w }), 11) + 9;
    if (y + h > bottom()) {
      doc.addPage();
      y = 50;
      tableHeader();
      doc.font('Helvetica').fontSize(9);
    }
    if (i % 2 === 1) doc.rect(L, y, W, h).fillColor(TINT).fill();
    const ty = y + 5;
    doc.fillColor(SOFT).text(when(t.at), COLS.date.x, ty, { width: COLS.date.w });
    doc.text(t.ref, COLS.ref.x, ty, { width: COLS.ref.w });
    doc.fillColor(INK).text(t.type, COLS.type.x, ty, { width: COLS.type.w });
    doc.text(t.details, COLS.details.x, ty, { width: COLS.details.w });
    doc.font('Helvetica-Bold').fillColor(t.amount < 0 ? RED : t.type === 'Repayment' ? GREEN : INK)
      .text(money(t.amount), COLS.amount.x, ty, { width: COLS.amount.w, align: 'right' });
    doc.font('Helvetica');
    y += h;
  });
  doc.moveTo(L, y).lineTo(R, y).lineWidth(0.75).strokeColor(RULE).stroke();

  // --- Footer on every page.
  const pages = doc.bufferedPageRange();
  for (let i = 0; i < pages.count; i++) {
    doc.switchToPage(pages.start + i);
    doc.page.margins.bottom = 0; // writing below the margin would otherwise start a new page
    const fy = doc.page.height - 36;
    doc.font('Helvetica').fontSize(8).fillColor(SOFT);
    doc.text(`${businessName} · ${formatRange(range.from, range.to)} · prepared with Shop Ledger from the records the business kept`, L, fy, { width: W - 70, lineBreak: false });
    doc.text(`Page ${i + 1} of ${pages.count}`, R - 70, fy, { width: 70, align: 'right', lineBreak: false });
  }

  doc.end();
  return done;
}
