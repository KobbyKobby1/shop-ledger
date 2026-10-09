import crypto from 'crypto';
import assert from 'assert';
import { isValidPaystackSignature, channelName } from '../src/payments/paystack';
import { escapeHtml, payPage } from '../src/payments/pages';

// Paystack webhooks: HMAC-SHA512 of the raw body with the secret key.
const key = 'sk_test_example';
const body = Buffer.from('{"event":"charge.success","data":{"reference":"SL-abc-1"}}');
const good = crypto.createHmac('sha512', key).update(body).digest('hex');
assert.ok(isValidPaystackSignature(body, good, key), 'valid signature accepted');
assert.ok(!isValidPaystackSignature(Buffer.from('{"event":"charge.success","data":{"reference":"SL-abc-2"}}'), good, key), 'tampered body rejected');
assert.ok(!isValidPaystackSignature(body, good, 'sk_test_other'), 'wrong key rejected');
assert.ok(!isValidPaystackSignature(body, undefined, key), 'missing header rejected');
assert.ok(!isValidPaystackSignature(body, good, ''), 'no key configured rejects everything');

assert.equal(channelName('mobile_money'), 'MoMo');
assert.equal(channelName('card'), 'Card');

// Anything a vendor or customer typed is escaped before it reaches the page.
assert.equal(escapeHtml(`<script>alert("x")</script> & 'q'`), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;q&#39;');
const page = payPage({ code: 'abc', shop: 'Ama <b>Kitchen</b>', title: '2 × jollof', amount: 60, name: '"><script>', error: 'Bad <input>' });
assert.ok(!page.includes('<script>') && !page.includes('<b>Kitchen'), 'payment page escapes shop name, prefilled values and errors');
assert.ok(page.includes('GHS 60.00'), 'payment page shows the amount');

console.log('ok - payments (webhook signature, page escaping)');
