import assert from 'assert';

// statement-pdf imports the DB pool via summary.ts; it needs a URL to construct (never connects).
process.env.DATABASE_URL ??= 'postgresql://unused@localhost/unused';
const { statementPdf } = require('../src/reports/statement-pdf');

const summary = { exceptions: null,
  sales: 150, salesCount: 1, creditSales: 0, expenses: 80, expensesCount: 1, creditExpenses: 0, repayments: 0, supplierPayments: 0, owingNow: 0, close: null,
  topProducts: [], customers: 1, deliveriesCompleted: 0, owedNow: 40, debtors: [{ id: 1, name: "Ama", balance: 40, oldestUnpaidDays: 3, phone: "233244000002" }], pendingDeliveries: 0,
};
// Enough rows to need several pages.
const txns = Array.from({ length: 150 }, (_, i) => ({
  at: new Date(Date.UTC(2026, 8, 1, i % 24)),
  type: 'Sale',
  ref: `#${i}`,
  details: `Fried Rice x${i}`,
  amount: 50,
}));

statementPdf('Ama Kitchen', { from: { y: 2026, m: 9, d: 1 }, to: { y: 2026, m: 9, d: 30 }, label: 'Sep' }, summary, txns).then(
  (pdf: Buffer) => {
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-', 'output is a PDF');
    const pages = (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;
    assert.ok(pages >= 3, `150 rows span several pages (got ${pages})`);
    console.log('ok - statement PDF');
  }
);
