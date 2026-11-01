import assert from 'assert';

process.env.DATABASE_URL ??= 'postgresql://unused@localhost/unused';
process.env.PUBLIC_URL = 'https://shopledger.example';
const { newCaseCode, isCaseCode, vendorCaseMessage, staffPhones, isStaff } = require('../src/payments/cases');

// Case numbers: short, unambiguous over the phone (no 0/O, 1/I/L), unique enough.
const codes = new Set(Array.from({ length: 500 }, () => newCaseCode()));
assert.equal(codes.size, 500, 'no repeats in 500');
for (const c of codes) {
  assert.ok(isCaseCode(c), `valid: ${c}`);
  assert.ok(!/[01OIL]/.test(c.slice(2)), `no look-alike characters: ${c}`);
}
assert.ok(isCaseCode('r-bx2ca8'), 'typed in lowercase still counts');
assert.ok(!isCaseCode('R-BX2CA'), 'too short');
assert.ok(!isCaseCode('BX2CA8'), 'needs the R-');

// The seller's alert: every fact needed to act, no chat-style filler.
const msg: string = vendorCaseMessage({
  c: { code: 'R-BX2CA8', customer_name: 'Ama Mensah', customer_phone: '233244000001', total: '51.50', vendor_share: '50.00', fee: '1.50' },
  shop: 'Mama Akos Kitchen', ownerPhone: '233550000000', order: '2 × jollof (large)', firstSale: '231',
});
for (const part of ['Duplicate payment: action required', 'Case R-BX2CA8', 'Order: 2 × jollof (large)', 'Ama Mensah, +233244000001',
  'GHS 51.50 twice', 'Sale #231', 'Please return GHS 50.00', 'within 3 days', 'Refund sent', 'https://shopledger.example/help', 'GHS 1.50 service fee']) {
  assert.ok(msg.includes(part), `message has: ${part}`);
}

// Staff numbers come only from STAFF_WHATSAPP.
process.env.STAFF_WHATSAPP = '+233 20 999 0000, 0551112222';
assert.deepEqual(staffPhones(), ['233209990000', '233551112222'], 'spaces and local format both work');
assert.ok(isStaff('233209990000') && !isStaff('233550000000'));
delete process.env.STAFF_WHATSAPP;
assert.ok(!isStaff('233209990000'), 'nobody is staff when it is not set');

console.log('ok - refund case numbers, seller alert, staff numbers');
