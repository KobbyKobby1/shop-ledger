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
