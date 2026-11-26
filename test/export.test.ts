import assert from 'assert';

process.env.DATABASE_URL ??= 'postgresql://unused@localhost/unused';
const { recordsWorkbook } = require('../src/reports/export');
const { xlsx } = require('../src/reports/xlsx');
const { receiptPdf } = require('../src/reports/receipt-pdf');

// The workbook is a store-only zip, so its XML parts can be read straight from the bytes.
const part = (buf: Buffer, name: string): string => {
  // The name also appears inside [Content_Types].xml; the entry is the one right after a local file header.
  for (let at = buf.indexOf(Buffer.from(name)); at >= 0; at = buf.indexOf(Buffer.from(name), at + 1)) {
    if (at >= 30 && buf.readUInt32LE(at - 30) === 0x04034b50) {
      const size = buf.readUInt32LE(at - 30 + 18);
      return buf.subarray(at + name.length, at + name.length + size).toString('utf8');
    }
  }
  assert.fail(`has ${name}`);
};

const summary = {
  sales: 150, salesCount: 2, creditSales: 60, expenses: 80, expensesCount: 1, creditExpenses: 0, repayments: 20, supplierPayments: 0,
  topProducts: [], customers: 1, deliveriesCompleted: 0, close: null, owedNow: 40, owingNow: 0, pendingDeliveries: 0, exceptions: null,
  debtors: [{ id: 1, name: 'Ama', balance: 40, oldestUnpaidDays: 3, phone: '233244000002' }],
};
const txns = [
  { at: new Date('2026-10-19T09:05:00Z'), type: 'Sale', ref: '#1', details: 'jollof x2', amount: 60, party: 'Ama', method: 'MoMo', voided: null },
  { at: new Date('2026-10-19T10:00:00Z'), type: 'Expense', ref: '#2', details: 'gas', amount: -80, party: null, method: null, voided: new Date('2026-10-20T08:00:00Z') },
  { at: new Date('2026-10-19T11:00:00Z'), type: 'Sale', ref: '#3', details: '=HYPERLINK("http://x","Pay") <b>&', amount: 90, party: '@SUM(A1)', method: null, voided: null },
];
const book: Buffer = recordsWorkbook({ shop: 'Ama Kitchen', period: 'October 2026', summary, txns, withVoided: false });
assert.equal(book.subarray(0, 2).toString(), 'PK', 'an .xlsx is a zip');
assert.ok(part(book, 'xl/workbook.xml').includes('name="Who owes you"'), 'three sheets: Summary, Transactions, Who owes you');

const tx = part(book, 'xl/worksheets/sheet2.xml');
// Accra date and time, amounts as real numbers (money style), money out negative.
assert.ok(tx.includes('>2026-10-19<') && tx.includes('>09:05<'), 'Accra date and time');
assert.ok(tx.includes('<c r="H5" s="2"><v>60</v></c>') && tx.includes('<v>-80</v>'), 'amounts are numbers, money out negative');
// A customer-typed formula is stored as text, escaped; the only formula is our total.
assert.ok(tx.includes('=HYPERLINK(&quot;http://x&quot;,&quot;Pay&quot;) &lt;b&gt;&amp;') && tx.includes('>@SUM(A1)<'), 'formula-like text stays text');
assert.equal((tx.match(/<f>/g) ?? []).length, 1, 'one formula: the total');
assert.ok(tx.includes('<f>SUM(H5:H7)</f>'), 'total sums the amount column');
assert.ok(tx.includes('state="frozen"') && tx.includes('<autoFilter ref="A4:H7"/>'), 'header frozen, filter on');

// EXPORT ALL: an "Undone on" column, and no total (it would count undone records).
const all = part(recordsWorkbook({ shop: 'Ama Kitchen', period: 'Everything', summary, txns, withVoided: true }), 'xl/worksheets/sheet2.xml');
assert.ok(all.includes('>Undone on<') && all.includes('>2026-10-20<') && !all.includes('<f>'), 'undone column, no total');

// Who owes you: local phone format, amount and days as numbers, a total.
const owed = part(book, 'xl/worksheets/sheet3.xml');
assert.ok(owed.includes('>0244 000 002<') && owed.includes('<v>40</v>') && owed.includes('<v>3</v>') && owed.includes('<f>SUM(C5:C5)</f>'));

// Characters XML can't hold are dropped instead of breaking the file.
assert.ok(!part(xlsx([{ name: 'S', columns: [{ header: 'A', width: 5 }], rows: [['badname']] }]), 'xl/worksheets/sheet1.xml').includes(''));

receiptPdf({
  shop: 'Mama Akos Kitchen', number: '231', at: new Date('2026-10-19T12:00:00Z'),
  lines: [{ what: '2 × jollof (large)', amount: 100 }, { what: 'kelewele', amount: 10 }],
  customer: 'Ama', method: 'MoMo', reference: 'SL-abc-123',
}).then((pdf: Buffer) => {
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-', 'receipt is a PDF');
  assert.equal((pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length, 1, 'fits on one page');
  console.log('ok - Excel export and receipt PDF');
});
