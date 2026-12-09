import assert from 'assert';
import { makeAlerter } from '../src/ops/alerts';

let t = 0;
const sent: string[] = [];
const alert = makeAlerter('https://example.test/hook', 'Shop Ledger', async (_u, body) => sent.push(JSON.parse(body).content), () => t);

assert.equal(alert('Payment 4821: amount mismatch'), true);
assert.equal(alert('Payment 4822: amount mismatch'), false, 'same error, other number: held');
t += 16 * 60_000;
assert.equal(alert('Payment 4823: amount mismatch'), true, 'sent again after 15 minutes');

// A burst: at most 5 in 10 minutes, then a count of what was held.
t += 11 * 60_000;
for (let i = 0; i < 8; i++) alert(`Job ${'abcdefgh'[i]} failed: ETIMEDOUT`);
assert.equal(sent.length, 2 + 5, 'five of the burst sent');
t += 11 * 60_000;
alert('Something new broke');
assert.ok(sent[sent.length - 1].includes('3 more errors not sent'), 'held count reported');
assert.ok(sent[0].startsWith('⚠️ Shop Ledger: Payment 4821'), 'labelled');
console.log('error alerts ok');
