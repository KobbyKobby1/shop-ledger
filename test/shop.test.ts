import assert from 'assert';

process.env.DATABASE_URL ??= 'postgresql://unused@localhost/unused';
const { slugify, readQuantities } = require('../src/payments/shop');

assert.equal(slugify('Mama Akos Kitchen'), 'mama-akos-kitchen');
assert.equal(slugify("Auntie Ésí's Wax Prints!!"), 'auntie-esi-s-wax-prints');
assert.equal(slugify('***'), 'shop', 'nothing usable -> "shop"');

// Only q<id> fields with whole quantities 1-99 count; prices never come from the form.
assert.deepEqual(readQuantities({ q12: '2', q13: '0', q14: '-1', q15: '1.5', q16: '100', price: '1', q17: ' 3 ' }), { q12: 2, q17: 3 });

// The same order from the same phone is one order, whatever order the rows came in.
const { cartKey } = require('../src/payments/links');
const a = { productId: 1, productName: 'jollof', label: 'large', quantity: 2, unitPrice: 50 };
const b = { productId: 2, productName: 'kelewele', label: null, quantity: 1, unitPrice: 10 };
assert.equal(cartKey([a, b], 'Osu', '233551112222'), cartKey([b, a], 'Osu', '233551112222'), 'row order does not matter');
assert.notEqual(cartKey([a, b], 'Osu', '233551112222'), cartKey([a, b], 'Osu', '233559998888'), 'another phone is another order');
assert.notEqual(cartKey([a], 'Osu', '233551112222'), cartKey([{ ...a, quantity: 3 }], 'Osu', '233551112222'), 'another quantity is another order');

// The per-address brake: GETs never count; the 61st POST in a minute is refused.
const { postLimiter } = require('../src/payments/limit');
const limiter = postLimiter(60, 60_000);
const run = (method: string, ip: string) => {
  let status = 200, passed = false;
  limiter({ method, ip }, { status(c: number) { status = c; return this; }, send() {} }, () => { passed = true; });
  return passed ? 'next' : status;
};
for (let n = 0; n < 60; n++) assert.equal(run('POST', '1.2.3.4'), 'next');
assert.equal(run('POST', '1.2.3.4'), 429, 'over the limit');
assert.equal(run('GET', '1.2.3.4'), 'next', 'pages still load');
assert.equal(run('POST', '5.6.7.8'), 'next', 'other addresses unaffected');

// The slip for a shop-page order carries the order through its form, escaped.
const { payPage } = require('../src/payments/pages');
const slip = payPage({ action: '/s/ama/pay', hidden: { q12: '2', note: '"><b>Osu' }, bill: { shop: 'Ama', lines: [{ what: 'jollof', amount: 100 }], subtotal: 100, fee: 3 } });
assert.ok(slip.includes('action="/s/ama/pay"') && slip.includes('name="q12" value="2"'), 'quantities travel with the form');
assert.ok(!slip.includes('"><b>'), 'hidden values escaped');

// Every checkout reference carries its link's code, so a payment on an EARLIER
// checkout of the same link is still found.
const { linkCodeFromReference } = require('../src/payments/links');
assert.equal(linkCodeFromReference('SL-k8Fq2Lw9xA-1a2b3c4d'), 'k8Fq2Lw9xA');
assert.equal(linkCodeFromReference('SL-k8Fq2Lw9xA-' + 'ab12'.repeat(8)), 'k8Fq2Lw9xA', 'new 128-bit references');
assert.equal(linkCodeFromReference('SL-k8Fq2Lw9xA-' + 'ab12'.repeat(5)), null, 'odd lengths are not ours');
assert.equal(linkCodeFromReference('SL-k8Fq2Lw9xA-zzzzzzzz'), null, 'not one of ours');
assert.equal(linkCodeFromReference('T123456789'), null, 'a Paystack-made reference');
assert.equal(linkCodeFromReference("SL-k8Fq2Lw9xA'--1a2b3c4d"), null, 'nothing odd gets through');

console.log('ok - shop page helpers, order key, form limit');
