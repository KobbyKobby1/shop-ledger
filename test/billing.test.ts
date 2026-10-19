import assert from 'assert';

process.env.DATABASE_URL ??= 'postgresql://unused@localhost/unused';
const { planState, isLocked, priceFor, ALLOWED_WHEN_EXPIRED } = require('../src/billing/plan');
const { shopNameProblem } = require('../src/commands/router');

const now = new Date('2026-10-19T10:00:00Z');
const days = (n: number) => new Date(now.getTime() + n * 86_400_000);

// Trial, paid, expired.
assert.deepEqual(planState({ trial_ends_at: days(9), paid_until: null }, now), { status: 'trial', until: days(9), daysLeft: 9 });
assert.equal(planState({ trial_ends_at: days(-20), paid_until: days(10) }, now).status, 'active');
const lapsed = planState({ trial_ends_at: days(-20), paid_until: days(-2) }, now);
assert.equal(lapsed.status, 'expired');
assert.deepEqual(lapsed.until, days(-2), 'expired shows when it lapsed');

// Billing switched off (no PLAN_PRICE_GHS): nobody is locked out.
delete process.env.PLAN_PRICE_GHS;
assert.equal(isLocked({ trial_ends_at: days(-20), paid_until: null }, now), false);
process.env.PLAN_PRICE_GHS = '50';
assert.equal(isLocked({ trial_ends_at: days(-20), paid_until: null }, now), true);
assert.equal(isLocked({ trial_ends_at: days(1), paid_until: null }, now), false);

// A founding seller keeps the price they first paid when the list price goes up.
process.env.PLAN_PRICE_GHS = '90';
assert.equal(priceFor({ plan_price: '50.00' }), 50);
assert.equal(priceFor({ plan_price: null }), 90);

// Reading and exporting your own records never locks.
for (const c of ['REPORT', 'STATEMENT', 'EXPORT', 'OWED', 'SUBSCRIBE', 'HELP']) assert.ok(ALLOWED_WHEN_EXPIRED.has(c), c);
assert.ok(!ALLOWED_WHEN_EXPIRED.has('SALE'));

// Sign-up: the shop's name.
assert.equal(shopNameProblem('Mama Akos Kitchen'), null);
assert.ok(shopNameProblem(''), 'empty');
assert.ok(shopNameProblem('x'.repeat(61)), 'too long');
assert.ok(shopNameProblem('hi'), 'a greeting is not a name');
assert.ok(shopNameProblem('sold 2 jollof'), 'a command is not a name');

console.log('ok - billing and sign-up');
