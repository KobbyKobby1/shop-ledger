import assert from 'assert';

process.env.DATABASE_URL ??= 'postgresql://unused@localhost/unused';
const { slugify, readQuantities } = require('../src/payments/shop');

assert.equal(slugify('Mama Akos Kitchen'), 'mama-akos-kitchen');
assert.equal(slugify("Auntie Ésí's Wax Prints!!"), 'auntie-esi-s-wax-prints');
assert.equal(slugify('***'), 'shop', 'nothing usable -> "shop"');

// Only q<id> fields with whole quantities 1-99 count; prices never come from the form.
assert.deepEqual(readQuantities({ q12: '2', q13: '0', q14: '-1', q15: '1.5', q16: '100', price: '1', q17: ' 3 ' }), { q12: 2, q17: 3 });

console.log('ok - shop page helpers');
