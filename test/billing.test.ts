import assert from 'assert';

process.env.DATABASE_URL ??= 'postgresql://unused@localhost/unused';
const { planState, hasPro, priceFor, periodPrice, PRO_COMMANDS } = require('../src/billing/plan');
const { shopNameProblem } = require('../src/commands/router');

const now = new Date('2026-10-19T10:00:00Z');
const days = (n: number) => new Date(now.getTime() + n * 86_400_000);

// Trial, Pro, then Free.
assert.deepEqual(planState({ trial_ends_at: days(9), paid_until: null }, now), { status: 'trial', until: days(9), daysLeft: 9 });
assert.equal(planState({ trial_ends_at: days(-20), paid_until: days(10) }, now).status, 'pro');
const ended = planState({ trial_ends_at: days(-20), paid_until: days(-2) }, now);
assert.equal(ended.status, 'free');
assert.deepEqual(ended.until, days(-2), 'free shows when Pro ended');

// Billing switched off (no PLAN_PRICE_GHS): everyone has every feature.
delete process.env.PLAN_PRICE_GHS;
assert.equal(hasPro({ trial_ends_at: days(-20), paid_until: null }, now), true);
process.env.PLAN_PRICE_GHS = '50';
assert.equal(hasPro({ trial_ends_at: days(-20), paid_until: null }, now), false, 'after the trial: Free');
assert.equal(hasPro({ trial_ends_at: days(1), paid_until: null }, now), true, 'on trial: Pro');

// A founding seller keeps the price they first paid when the list price goes up.
process.env.PLAN_PRICE_GHS = '90';
assert.equal(priceFor({ plan_price: '50.00' }), 50);
assert.equal(priceFor({ plan_price: null }), 90);

// Week / month / 3 months from the monthly price.
assert.equal(periodPrice(50, 'week'), 15);
assert.equal(periodPrice(50, 'month'), 50);
assert.equal(periodPrice(50, 'quarter'), 140);

// Free keeps recording, reports, debts and EXPORT (records are never held back); Pro adds the money tools.
for (const c of ['LINK', 'SHOP', 'STATEMENT', 'SUMMARY']) assert.ok(PRO_COMMANDS.has(c), c);
for (const c of ['SALE', 'EXPENSE', 'REPORT', 'EXPORT', 'OWED', 'REMIND', 'UNDO', 'PLAN', 'SUBSCRIBE', 'DELETE']) assert.ok(!PRO_COMMANDS.has(c), c);

// Sign-up: the shop's name.
assert.equal(shopNameProblem('Mama Akos Kitchen'), null);
assert.ok(shopNameProblem(''), 'empty');
assert.ok(shopNameProblem('x'.repeat(61)), 'too long');
assert.ok(shopNameProblem('hi'), 'a greeting is not a name');
assert.ok(shopNameProblem('sold 2 jollof'), 'a command is not a name');

console.log('ok - billing and sign-up');
