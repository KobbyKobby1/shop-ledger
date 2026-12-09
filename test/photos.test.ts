import assert from 'assert';

process.env.DATABASE_URL ??= 'postgresql://unused@localhost/unused';
process.env.PUBLIC_URL ??= 'https://shop.example';

const { shopPage, previewTags } = require('../src/payments/pages');

const items = [
  { key: 'q1', name: 'Sneakers', label: 'size 40-42', price: 300, soldOut: false, photo: '/img/7?v=1' },
  { key: 'q2', name: 'Sneakers', label: 'size 43-45', price: 320, soldOut: false },
  { key: 'q3', name: '<b>Tote</b>', label: null, price: 150, soldOut: true },
];
const html: string = shopPage({ shop: 'Ama & Co', slug: 'ama-co', items });

// Sizes of one product share one row and its photo.
assert.equal((html.match(/<li class="good">/g) ?? []).length, 2, 'one row per product');
assert.equal((html.match(/src="\/img\/7\?v=1"/g) ?? []).length, 1, 'photo shown once');
// A product without a photo gets its initial, escaped like everything else.
assert.ok(html.includes('&lt;b&gt;Tote&lt;/b&gt;') && !html.includes('<b>Tote</b>'), 'names escaped');
assert.ok(html.includes('Sold out'), 'sold out shown');
assert.ok(html.includes('1 item<'), 'sold-out products are not counted');
// The link preview uses the shop's own photo; without one, our card.
assert.ok(html.includes('content="https://shop.example/img/7?v=1"'), 'og:image is the product photo');
assert.ok(previewTags({ title: 't', description: 'd', path: '/' }).includes('/og.png'), 'default card');
// Share goes to WhatsApp with the shop link, encoded.
assert.ok(html.includes('https://wa.me/?text=Ama%20%26%20Co'), 'share link encoded');

console.log('photos ok');

// POST: captions the owner forwards to their status.
{
  const { shopCaption, productCaption, POST_MAX_PRODUCTS } = require('../src/commands/handlers/post');
  const url = 'https://shop.example/s/ama';
  const it = (name: string, price: number, label: string | null = null, soldOut = false) => ({ productId: 1, name, label, price, soldOut });
  const all = shopCaption('Ama Styles', [it('Sneakers', 300, 'size 40-42'), it('Sneakers', 320.5, 'size 43-45'), it('Tote', 150), it('Gone', 9, null, true)], url);
  assert.ok(all.includes('• Sneakers, from GHS 300') && all.includes('• Tote, GHS 150'), 'one line per product, whole cedis without .00');
  assert.ok(!all.includes('Gone'), 'sold out left off');
  assert.ok(all.trim().endsWith(url), 'ends with the shop link');
  const many = shopCaption('S', Array.from({ length: POST_MAX_PRODUCTS + 3 }, (_, i) => it(`P${i}`, 10)), url);
  assert.ok(many.includes('and 3 more on the page'), 'long lists are capped');
  const one = productCaption('Ama Styles', [it('Sneakers', 300, 'size 40-42'), it('Sneakers', 12.5, 'size 43-45', true)], url);
  assert.equal(one, `*Sneakers* at Ama Styles\nSize 40-42, GHS 300\n\nOrder and pay with MoMo or card: ${url}`);
  assert.ok(productCaption('S', [it('Tea', 5)], url).startsWith('*Tea* at S\nGHS 5\n'), 'single price, no label');
}

// Receipts: the shop's number shown the way people read it.
{
  const { displayPhone } = require('../src/reports/receipt-pdf');
  assert.equal(displayPhone('233241234567'), '+233 24 123 4567');
  assert.equal(displayPhone('447700900123'), '+447700900123');
}
console.log('posts and receipt details ok');

// Ready-made shops for outreach: a preview that can't take orders, and a claim link.
{
  const { claimCode } = require('../src/db/drafts');
  for (let i = 0; i < 50; i++) assert.match(claimCode(), /^[A-HJKMNP-Z2-9]{6}$/, 'claim codes avoid 0/O and 1/I/L');
  const preview: string = shopPage({
    shop: 'Kofi <Kicks>',
    slug: 'kofi-kicks',
    items: [{ key: 'd1', name: 'Slides', label: null, price: 120, soldOut: false }],
    preview: { claimUrl: 'https://wa.me/233550000000?text=CLAIM%20K7M2QX' },
  });
  assert.ok(!preview.includes('<form') && !preview.includes('data-d="1"'), 'no ordering on a preview');
  assert.ok(preview.includes('href="https://wa.me/233550000000?text=CLAIM%20K7M2QX"'), 'claim link');
  assert.ok(preview.includes('content="noindex"'), 'kept out of search');
  assert.ok(preview.includes('Kofi &lt;Kicks&gt;') && !preview.includes('<Kicks>'), 'name escaped');
  assert.ok(!preview.includes('id="share"'), 'no Share button before it is claimed');
}
console.log('ready-made shops ok');
