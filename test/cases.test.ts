import assert from 'assert';

process.env.DATABASE_URL ??= 'postgresql://unused@localhost/unused';
process.env.PUBLIC_URL = 'https://shopledger.example';
const { newCaseCode, isCaseCode, vendorRefundNotice, recoveryFor, staffPhones, isStaff } = require('../src/payments/cases');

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

// The seller is told only once it's refunded: what happened, what will be deducted, nothing to do.
const msg: string = vendorRefundNotice(
  { code: 'R-BX2CA8', customer_name: 'Ama Mensah', total: '51.50', vendor_share: '50.00' }, '2 × jollof (large)', '231'
);
for (const part of ['Duplicate payment refunded', 'Case R-BX2CA8', 'Order: 2 × jollof (large) (Sale #231)', 'Customer: Ama Mensah',
  'refunded the second payment of GHS 51.50', 'Your share of that payment (GHS 50.00)', 'deducted from your next online payments', 'No action is needed']) {
  assert.ok(msg.includes(part), `message has: ${part}`);
}
assert.ok(!msg.includes('233'), 'no customer phone number in the seller notice');

// How much of one payment goes to recovering a refund.
assert.equal(recoveryFor(50, 0, 30), 30, 'never more than the price of the sale');
assert.equal(recoveryFor(50, 0, 80), 50, 'never more than what is owed');
assert.equal(recoveryFor(50, 40, 80), 10, 'less what open checkouts already set aside');
assert.equal(recoveryFor(50, 60, 80), 0, 'never negative');
assert.equal(recoveryFor(0, 0, 80), 0, 'nothing owed, nothing taken');
assert.equal(recoveryFor(10.005, 0, 80), 10.01, 'rounded to the pesewa');

// Staff numbers come only from STAFF_WHATSAPP.
process.env.STAFF_WHATSAPP = '+233 20 999 0000, 0551112222';
assert.deepEqual(staffPhones(), ['233209990000', '233551112222'], 'spaces and local format both work');
assert.ok(isStaff('233209990000') && !isStaff('233550000000'));
delete process.env.STAFF_WHATSAPP;
assert.ok(!isStaff('233209990000'), 'nobody is staff when it is not set');

// Proof of being the customer: the case number and phone are NOT enough (the
// seller has both). Only the private token or the second payment's reference.
const { customerCanAct, MAX_FAILED_PROOFS } = require('../src/payments/cases');
const kase = { customer_token: 'tok_abcdefghijklmnop', payment_reference: 'SL-k8Fq2Lw9xA-bbbbbbbb' };
assert.ok(!customerCanAct(kase), 'nothing given: no');
assert.ok(customerCanAct(kase, 'tok_abcdefghijklmnop'), 'the private token: yes');
assert.ok(!customerCanAct(kase, 'tok_abcdefghijklmnoX'), 'a wrong token: no');
assert.ok(customerCanAct(kase, undefined, ' SL-k8Fq2Lw9xA-bbbbbbbb '), 'the second payment reference: yes');
assert.ok(!customerCanAct(kase, undefined, 'SL-k8Fq2Lw9xA-aaaaaaaa'), 'the FIRST payment reference (on the receipt the seller has): no');
assert.ok(!customerCanAct(kase, undefined, 'SL-k8Fq2Lw9xA-bbbbbbbb', MAX_FAILED_PROOFS), 'after too many wrong guesses, references stop working');
assert.ok(customerCanAct(kase, 'tok_abcdefghijklmnop', undefined, MAX_FAILED_PROOFS), '...but the private link still does');
assert.ok(!customerCanAct({ ...kase, customer_token: null }, 'anything'), 'a case without a token accepts no token');

console.log('ok - refund case numbers, seller notice, recovery amounts, staff numbers, customer proof');
