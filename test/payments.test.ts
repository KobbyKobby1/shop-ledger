import crypto from 'crypto';
import assert from 'assert';
import { isValidPaystackSignature, channelName, serviceFee } from '../src/payments/paystack';
import { escapeHtml, payPage, receiptPage, shopPage, previewTags } from '../src/payments/pages';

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
const bill = { shop: 'Ama <b>Kitchen</b>', lines: [{ what: '2 × jollof (large)', each: 'GHS 50.00 each', amount: 100 }], subtotal: 100, fee: 3 };
const page = payPage({ action: '/p/abc', bill, name: '"><script>', error: 'Bad <input>' });
assert.ok(!page.includes('<script>') && !page.includes('<b>Kitchen'), 'payment page escapes shop name, prefilled values and errors');
// The breakdown: what goes to the shop, the service fee, and the total paid.
assert.ok(page.includes('GHS 100.00') && page.includes('Service fee') && page.includes('GHS 3.00'), 'page shows the vendor price and the fee');
assert.ok(page.includes('Pay GHS 103.00'), 'the button charges price + fee');
const receipt = receiptPage({ bill, payer: 'Ama', paidAt: new Date('2026-10-09T17:50:00Z'), reference: 'abc' });
assert.ok(receipt.includes('Payment received') && receipt.includes('GHS 103.00'), 'receipt says paid, with the total');

// The service fee: 3% by default, never under GHS 0.50.
assert.equal(serviceFee(100), 3);
assert.equal(serviceFee(10), 0.5);
assert.equal(serviceFee(33.33), 1);

// A plan payment has no fee: the slip shows just the total.
const plan = payPage({ action: '/p/p1', bill: { shop: 'Shop Ledger', lines: [{ what: 'Shop Ledger plan, 1 month', amount: 50 }], subtotal: 50, fee: 0 } });
assert.ok(!plan.includes('Service fee') && plan.includes('Pay GHS 50.00'), 'no fee lines when the fee is 0');
// A storefront order shows where to deliver.
const order = payPage({ action: '/p/c1', bill: { ...bill, note: 'East Legon <near Shell>' } });
assert.ok(order.includes('Deliver to: East Legon &lt;near Shell&gt;'), 'delivery note shown, escaped');

// The shop page: escaped names, a stepper per price, sold-out rows without one.
const shop = shopPage({
  shop: 'Ama <Kitchen>',
  slug: 'ama-kitchen',
  items: [
    { key: 'q1', name: 'jollof', label: 'large', price: 50, soldOut: false },
    { key: 'q2', name: '<img>', label: null, price: 10, soldOut: true },
  ],
});
assert.ok(!shop.includes('<Kitchen>') && !shop.includes('<img>'), 'shop page escapes names');
assert.ok(shop.includes('name="q1"') && !shop.includes('name="q2"'), 'sold-out items cannot be ordered');
assert.ok(shop.includes('action="/s/ama-kitchen"'));

// Link previews: absolute image URL, escaped text, a shop's own products in the description.
process.env.PUBLIC_URL = 'https://shopledger.example';
const tags = previewTags({ title: 'Ama "Kitchen"', description: '<b>x</b>', path: '/s/ama' });
assert.ok(tags.includes('content="https://shopledger.example/og.png"'), 'preview image is an absolute URL');
assert.ok(tags.includes('content="https://shopledger.example/s/ama"') && !tags.includes('<b>') && tags.includes('Ama &quot;Kitchen&quot;'), 'preview text escaped');
assert.ok(shop.includes('og:description" content="Order jollof. Pay by Mobile Money or card."'), 'shop preview lists what is for sale (not sold-out items)');
assert.ok(order.includes('og:title" content="Pay Ama &lt;b&gt;Kitchen&lt;/b&gt;"'), 'payment preview names the shop');

console.log('ok - payments (webhook signature, page escaping)');
