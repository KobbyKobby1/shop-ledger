import { Router } from 'express';
import { ShopItem, shopPage } from '../payments/pages';

// Dev-only (mounted with the simulator, never on a public server): the shop
// page with demo data and with the worst realistic data, behind a switch, so
// layout breaks show up before a seller's real menu finds them.
//   /dev/shop?data=demo | worst | empty | one | 40
// No limits exist on product names or size labels (TEXT columns), so the
// worst case uses long but believable values; prices go up to what a shop
// selling phones or gold might charge.

const item = (n: number, name: string, price: number, label: string | null = null, soldOut = false): ShopItem => ({
  key: `q${n}`,
  name,
  label,
  price,
  soldOut,
});

const DEMO: ShopItem[] = [
  item(1, 'Jollof', 30, 'small'),
  item(2, 'Jollof', 40, 'medium'),
  item(3, 'Jollof', 50, 'large'),
  item(4, 'Waakye', 35),
  item(5, 'Kelewele', 15),
];

// The failures spread across the first rows, as real data mixes them.
const WORST: ShopItem[] = [
  item(1, 'Waakye with shito, gari, spaghetti, egg, wele, fish and avocado (family pack)', 185, 'Extra large, for 4 people, with extra shito on the side'),
  item(2, 'Tea', 5),
  item(3, 'Fufu ne abɛnkwan ne nkate nkwan (Ɔkɔmfo Anokye special)', 75, 'Ɛkɔ kɛse'),
  item(4, '🍗🍟 Chicken & chips combo 🔥', 95.5, '2 pieces + chips + 🥤'),
  item(5, 'SuperSaverFamilyComboMegaPackWithDrinks', 240),
  item(6, 'Samsung Galaxy A55 5G 256GB (sealed, with Ghana warranty)', 12_499.99, 'Awesome Navy'),
  item(7, 'Generator, 7.5 kVA diesel, key start', 1_250_000, null, true),
  item(8, 'Kente cloth, 6 yards, hand-woven in Bonwire', 4_850, 'Adwinasa, gold and green'),
  item(9, 'Jollof', 30, 'small'),
  item(10, 'Jollof', 40, 'medium'),
  item(11, 'Jollof', 50, 'large'),
  item(12, 'Jollof', 60, 'extra large'),
  item(13, 'Sobolo (bissap) 500ml', 10, null, true),
  item(14, 'Bread', 0.5),
];

const FORTY: ShopItem[] = Array.from({ length: 40 }, (_, i) => {
  const names = ['Jollof', 'Waakye', 'Banku & tilapia', 'Kenkey & fish', 'Red red', 'Fried rice', 'Kelewele', 'Kontomire stew', 'Light soup & fufu', 'Groundnut soup'];
  const sizes = ['small', 'medium', 'large', 'family'];
  return item(100 + i, names[i % names.length], 20 + (i % 4) * 15, sizes[Math.floor(i / names.length) % sizes.length], i % 9 === 4);
}).sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.price - b.price); // as the database sorts a real menu

const SETS: Record<string, { shop: string; items: ShopItem[] }> = {
  demo: { shop: 'Hells Kitchen', items: DEMO },
  worst: { shop: "Auntie Akosua Asantewaa's Chop Bar & Catering Services", items: WORST },
  empty: { shop: 'Hells Kitchen', items: [] },
  one: { shop: 'Hells Kitchen', items: [item(1, 'Jollof', 30)] },
  '40': { shop: 'Hells Kitchen', items: FORTY },
};

/** The switch, fixed at the bottom centre, above the page's own bottom bar. Plain chrome, not part of the design. */
function toggle(current: string): string {
  const seg = (key: string, label: string) =>
    `<a href="?data=${key}" style="padding:6px 10px;border-radius:999px;text-decoration:none;color:#111;${key === current ? 'background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.2)' : ''}">${label}</a>`;
  return `<nav aria-label="Test data" style="position:fixed;left:50%;bottom:84px;transform:translateX(-50%);z-index:99;display:flex;gap:2px;padding:3px;border-radius:999px;background:#ddd;font:600 12px system-ui,sans-serif;white-space:nowrap">${seg('demo', 'Demo data')}${seg('worst', 'Worst case')}${seg('empty', 'Empty')}${seg('one', 'One')}${seg('40', '40 items')}</nav>`;
}

export const shopFixturesRouter = Router();
shopFixturesRouter.get('/dev/shop', (req, res) => {
  const key = typeof req.query.data === 'string' && SETS[req.query.data] ? req.query.data : 'demo';
  const set = SETS[key];
  res.send(shopPage({ shop: set.shop, slug: 'test-shop', items: set.items }).replace('</body>', `${toggle(key)}</body>`));
});
