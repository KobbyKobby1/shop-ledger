import assert from 'assert';

process.env.DATABASE_URL ??= 'postgresql://unused@localhost/unused';

// New-stock alerts: what the seller types becomes one clean line.
const { cleanAlertText, ALERT_MAX_LENGTH } = require('../src/db/alerts');
assert.equal(cleanAlertText(': black sneakers,\n  sizes 40 to 45 '), 'black sneakers, sizes 40 to 45');
assert.equal(cleanAlertText('   '), '', 'nothing to say');
assert.equal(cleanAlertText('x'.repeat(500)).length, ALERT_MAX_LENGTH, 'capped');

// The preview is exactly what customers read, without a doubled full stop.
const { alertPreview } = require('../src/commands/handlers/newstock');
assert.equal(alertPreview('Ama Styles', 'black sneakers.'), 'New from Ama Styles: black sneakers. Tap below to see it and order.');

// Meta rejects a template body that starts or ends with a variable, and the
// stop button must be there: it's how customers leave.
const { CUSTOMER_TEMPLATES } = require('../src/whatsapp/notify');
const t = CUSTOMER_TEMPLATES.newStock;
assert.ok(!/^\{\{/.test(t.body) && !/\}\}[.!]?$/.test(t.body), 'no variable at either end');
assert.equal((t.body.match(/\{\{\d\}\}/g) ?? []).length, t.example.length, 'an example for every variable');
assert.equal(t.category, 'MARKETING');
assert.ok(t.stopButtonText);

// The tick: offered on sales and shop orders only, unticked unless the customer ticked it.
const { offersAlerts, readAlerts } = require('../src/payments/routes');
assert.equal(offersAlerts({ kind: 'sale' }), true);
assert.equal(offersAlerts({ kind: 'cart' }), true);
assert.equal(offersAlerts({ kind: 'debt' }), false, 'paying a debt is not signing up for news');
assert.equal(offersAlerts({ kind: 'subscription' }), false);
assert.equal(readAlerts({ alerts: 'on' }), true);
assert.equal(readAlerts({}), false);
assert.equal(readAlerts({ alerts: 'yes' }), false, 'only the checkbox value counts');

const { payPage } = require('../src/payments/pages');
const bill = { shop: 'Ama <Styles>', lines: [{ what: 'sneakers', amount: 300 }], subtotal: 300, fee: 9 };
const offered = payPage({ action: '/p/abc', bill, alerts: { checked: false } });
assert.ok(offered.includes('name="alerts"'), 'tick shown');
assert.ok(!/name="alerts" checked/.test(offered), 'never ticked for them');
assert.ok(offered.includes('Ama &lt;Styles&gt;’s new stock'), 'shop name escaped');
assert.ok(/name="alerts" checked/.test(payPage({ action: '/p/abc', bill, alerts: { checked: true } })), 'kept after a form error');
assert.ok(!payPage({ action: '/p/abc', bill }).includes('name="alerts"'), 'not on debt or plan payments');

// "NEW: black sneakers" is the NEW command, like "NEW black sneakers".
const { splitCommand } = require('../src/commands/parser');
assert.deepEqual(splitCommand('NEW: black sneakers'), { command: 'NEW', rest: 'black sneakers' });
assert.deepEqual(splitCommand('summary daily on 21:30'), { command: 'SUMMARY', rest: 'daily on 21:30' }, 'colons later on are untouched');

console.log('ok - new-stock alerts: text, template rules, opt-in tick');
