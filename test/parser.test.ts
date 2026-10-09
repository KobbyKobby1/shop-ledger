import { splitCommand, splitPipeArgs, splitAmountFirst, parseAmount, parseSaleLead, closestMatch, unquote, splitSalePhrase, parsePriceList, splitSizeLabel, matchPrice, internationalPhone, whatsappLink } from '../src/commands/parser';
import { didYouMean } from '../src/commands/types';

function assertEqual(actual: unknown, expected: unknown, label: string) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    console.error(`FAIL: ${label}\n  expected ${e}\n  got      ${a}`);
    process.exitCode = 1;
  } else {
    console.log(`ok - ${label}`);
  }
}

assertEqual(
  splitCommand('SALE 150 | Fried Rice | Ama | MoMo'),
  { command: 'SALE', rest: '150 | Fried Rice | Ama | MoMo' },
  'splitCommand: SALE'
);

assertEqual(
  splitCommand('report week'),
  { command: 'REPORT', rest: 'week' },
  'splitCommand: lowercase input'
);

assertEqual(
  splitPipeArgs('150 | Fried Rice | Ama | MoMo'),
  ['150', 'Fried Rice', 'Ama', 'MoMo'],
  'splitPipeArgs: SALE args'
);

assertEqual(
  splitPipeArgs('| Kwame | East Legon | 055XXXXXXX | GHS 40'),
  ['Kwame', 'East Legon', '055XXXXXXX', 'GHS 40'],
  'splitPipeArgs: DELIVERY leading pipe'
);

// JSON.stringify renders undefined array slots as null.
assertEqual(
  splitPipeArgs('150 | Fried Rice |  | MoMo'),
  ['150', 'Fried Rice', null, 'MoMo'],
  'splitPipeArgs: blank field keeps later fields in place'
);

assertEqual(parseAmount('GHS 1,450'), 1450, 'parseAmount: GHS with comma');
assertEqual(parseAmount('40'), 40, 'parseAmount: bare number');
assertEqual(parseAmount('nonsense'), null, 'parseAmount: no digits');

// SALE first field: total, qty x unit price, or qty + product name.
assertEqual(parseSaleLead('150'), { quantity: 1, amount: 150 }, 'parseSaleLead: plain total');
assertEqual(parseSaleLead('1,450'), { quantity: 1, amount: 1450 }, 'parseSaleLead: total with comma');
assertEqual(parseSaleLead('GHS 150'), { quantity: 1, amount: 150 }, 'parseSaleLead: GHS prefix');
assertEqual(parseSaleLead('150 cedis'), { quantity: 1, amount: 150 }, 'parseSaleLead: cedis suffix');
assertEqual(parseSaleLead('3x50'), { quantity: 3, amount: 150 }, 'parseSaleLead: 3x50');
assertEqual(parseSaleLead('3 x GHS 12.50'), { quantity: 3, amount: 37.5 }, 'parseSaleLead: 3 x GHS 12.50');
assertEqual(parseSaleLead('3 Fried Rice'), { quantity: 3, product: 'Fried Rice' }, 'parseSaleLead: qty + product');
assertEqual(parseSaleLead('3x Fried Rice'), { quantity: 3, product: 'Fried Rice' }, 'parseSaleLead: qty x product');
assertEqual(parseSaleLead('2 xtra spicy wings'), { quantity: 2, product: 'xtra spicy wings' }, 'parseSaleLead: product starting with x');
assertEqual(parseSaleLead('3 50'), null, 'parseSaleLead: ambiguous "3 50" rejected');
assertEqual(parseSaleLead('rice'), null, 'parseSaleLead: no number');

// Commas and new lines work as separators (| is hard to type on phones);
// a comma between digits is a thousands separator, not a field break.
assertEqual(
  splitPipeArgs('1,450, Fried Rice, , MoMo'),
  ['1,450', 'Fried Rice', null, 'MoMo'],
  'splitPipeArgs: commas as separators, thousands comma kept'
);
assertEqual(splitPipeArgs('150\nFried Rice\nAma'), ['150', 'Fried Rice', 'Ama'], 'splitPipeArgs: new lines');
assertEqual(splitPipeArgs(', Kwame, East Legon'), ['Kwame', 'East Legon'], 'splitPipeArgs: leading comma');

// Amount-first commands don't need a separator after the number.
assertEqual(splitAmountFirst('80 gas refill'), ['80', 'gas refill'], 'splitAmountFirst: no separator');
assertEqual(splitAmountFirst('GHS 1,450 rent'), ['GHS 1,450', 'rent'], 'splitAmountFirst: GHS + thousands');
assertEqual(splitAmountFirst('80 | Gas refill'), ['80', 'Gas refill'], 'splitAmountFirst: pipe still works');
assertEqual(splitAmountFirst('50 kwame, extra'), ['50', 'kwame', 'extra'], 'splitAmountFirst: later fields kept');
assertEqual(splitAmountFirst('80'), ['80'], 'splitAmountFirst: number only');

// The command keyword ends at a separator too, not just a space.
assertEqual(splitCommand('DELIVERY, Kwame, East Legon'), { command: 'DELIVERY', rest: 'Kwame, East Legon' }, 'splitCommand: comma after keyword');
assertEqual(splitCommand('SALE|150|Rice'), { command: 'SALE', rest: '150|Rice' }, 'splitCommand: pipe after keyword');
assertEqual(splitCommand('REPORT'), { command: 'REPORT', rest: '' }, 'splitCommand: keyword only');
assertEqual(splitCommand('s\n150\nrice'), { command: 'S', rest: '150\nrice' }, 'splitCommand: new line after keyword');

// Amounts are strict: garbage is rejected rather than guessed at.
for (const bad of ['-50', '3 for 40', '1.2.3', '0', '14,50', '9999999999', '12abc3']) {
  assertEqual(parseAmount(bad), null, `parseAmount: rejects "${bad}"`);
}
assertEqual(parseAmount('GH¢ 20'), 20, 'parseAmount: GH¢ prefix');
assertEqual(parseAmount('12.5 cedis'), 12.5, 'parseAmount: cedis suffix');

// Name first or amount first both work for PRICE / PAID / EXPENSE / STOCK.
assertEqual(splitAmountFirst('Fried Rice 50'), ['50', 'Fried Rice'], 'splitAmountFirst: name then amount');
assertEqual(splitAmountFirst('Kwame 50'), ['50', 'Kwame'], 'splitAmountFirst: PAID Kwame 50');
assertEqual(splitAmountFirst('Kwame | 50'), ['50', 'Kwame'], 'splitAmountFirst: name | amount');
assertEqual(splitAmountFirst('7up 5'), ['5', '7up'], 'splitAmountFirst: name starting with a digit');
assertEqual(splitAmountFirst('5 7up'), ['5', '7up'], 'splitAmountFirst: amount then digit-name');

// SALE: product first, and names like 7up.
assertEqual(parseSaleLead('fried rice 150'), { quantity: 1, amount: 150, product: 'fried rice' }, 'parseSaleLead: sold rice 150');
assertEqual(parseSaleLead('7up 10'), { quantity: 1, amount: 10, product: '7up' }, 'parseSaleLead: 7up 10 is not 7 x "up 10"');
assertEqual(parseSaleLead('0 rice'), null, 'parseSaleLead: zero quantity rejected');

// Typos of existing names.
const names = ['Fried Rice', 'Jollof', 'Ama'];
assertEqual(closestMatch('fried rce', names), 'Fried Rice', 'closestMatch: one letter missing');
assertEqual(closestMatch('jolof', names), 'Jollof', 'closestMatch: double letter');
assertEqual(closestMatch('rice', names), null, 'closestMatch: different product, no suggestion');
assertEqual(closestMatch('fried rice', names), null, 'closestMatch: exact (any case) is not a typo');
assertEqual(unquote('"fried rce"'), { name: 'fried rce', exact: true }, 'unquote: quoted name taken literally');

// "Did you mean" buttons resend the original message with the name fixed or quoted.
assertEqual(
  didYouMean('SALE 3 fried rce | Ama', 'fried rce', 'Fried Rice', 'product', true).options,
  [
    { id: 'SALE 3 Fried Rice | Ama', title: 'Yes' },
    { id: 'SALE 3 "fried rce" | Ama', title: "No, it's new" },
  ],
  'didYouMean: Yes fixes the name, No quotes it'
);

// Sales typed without separators, split using the shop's known names.
const known = {
  products: ['Rice', 'Fried Rice', 'Jollof'],
  customers: ['Ama', 'Kofi Mensah'],
  payments: ['cash', 'momo', 'mobile money', 'credit', 'pay later'],
};
assertEqual(splitSalePhrase('rice ama momo', known), [{ product: 'rice', customer: 'ama', payment: 'momo' }], 'splitSalePhrase: known product, customer, payment');
assertEqual(splitSalePhrase('fried rice ama', known), [{ product: 'fried rice', customer: 'ama' }], 'splitSalePhrase: longest product wins (fried rice, not rice)');
assertEqual(splitSalePhrase('jollof kwame mobile money', known), [{ product: 'jollof', customer: 'kwame', payment: 'mobile money' }], 'splitSalePhrase: new customer, two-word payment');
assertEqual(splitSalePhrase('waakye kofi mensah pay later', known), [{ product: 'waakye', customer: 'kofi mensah', payment: 'pay later' }], 'splitSalePhrase: new product, known two-word customer');
assertEqual(splitSalePhrase('fried rice', known), [{ product: 'fried rice' }], 'splitSalePhrase: product only');
assertEqual(splitSalePhrase('momo', known), [{ product: 'momo' }], 'splitSalePhrase: a lone word is the product, never just a payment');
assertEqual(
  splitSalePhrase('kelewele yaw cash', known),
  [{ product: 'kelewele yaw', payment: 'cash' }, { product: 'kelewele', customer: 'yaw', payment: 'cash' }],
  'splitSalePhrase: new product + new customer -> both readings offered'
);

// Joining words ("to", "for"...) are skipped, and a total typed among the parts is picked up.
assertEqual(
  splitSalePhrase('jollof to kwame for 150 momo', known),
  [{ product: 'jollof', customer: 'kwame', payment: 'momo', amount: 150 }],
  'splitSalePhrase: to/for skipped, amount in the middle'
);
assertEqual(
  splitSalePhrase('fried rice for ama by momo', known),
  [{ product: 'fried rice', customer: 'ama', payment: 'momo' }],
  'splitSalePhrase: for/by skipped'
);
assertEqual(
  splitSalePhrase('jollof kwame momo GHS 150', known),
  [{ product: 'jollof', customer: 'kwame', payment: 'momo', amount: 150 }],
  'splitSalePhrase: payment before the amount, GHS prefix'
);
assertEqual(
  splitSalePhrase('rice with chicken to ama', { ...known, products: [...known.products, 'Rice with Chicken'] }),
  [{ product: 'rice with chicken', customer: 'ama' }],
  'splitSalePhrase: "with" stays part of the product name'
);

// Several prices per product (jollof 30 / 40 / 50), optionally with size names.
const knownFood = ['jollof', 'Fried Rice'];
assertEqual(parsePriceList('jollof 30', knownFood), { product: 'jollof', prices: [{ price: 30 }] }, 'parsePriceList: one price');
assertEqual(
  parsePriceList('jollof 30, 40, 50', knownFood),
  { product: 'jollof', prices: [{ price: 30 }, { price: 40 }, { price: 50 }] },
  'parsePriceList: several prices'
);
assertEqual(
  parsePriceList('jollof small 30, medium 40, large 50', knownFood),
  { product: 'jollof', prices: [{ price: 30, label: 'small' }, { price: 40, label: 'medium' }, { price: 50, label: 'large' }] },
  'parsePriceList: size then price'
);
assertEqual(
  parsePriceList('jollof 30 small, 40 medium, 50 large', knownFood),
  { product: 'jollof', prices: [{ price: 30, label: 'small' }, { price: 40, label: 'medium' }, { price: 50, label: 'large' }] },
  'parsePriceList: price then size'
);
assertEqual(parsePriceList('50 jollof', knownFood), { product: 'jollof', prices: [{ price: 50 }] }, 'parsePriceList: amount first');
assertEqual(parsePriceList('banku with tilapia 60'), { product: 'banku with tilapia', prices: [{ price: 60 }] }, 'parsePriceList: long name');
assertEqual(parsePriceList('kenkey'), null, 'parsePriceList: no price -> null');

const sizes = [{ product: 'jollof', label: 'large' }, { product: 'jollof', label: 'small' }];
assertEqual(splitSizeLabel('large jollof', sizes), { name: 'jollof', label: 'large' }, 'splitSizeLabel: size first');
assertEqual(splitSizeLabel('Jollof Small', sizes), { name: 'jollof', label: 'small' }, 'splitSizeLabel: size last, any case');
assertEqual(splitSizeLabel('medium jollof', sizes), { name: 'medium jollof' }, 'splitSizeLabel: unknown size left alone');

// 120 for 4 = 30 each, which is one of the prices; 27.50 isn't.
assertEqual(matchPrice(120 / 4, [{ price: 30 }, { price: 40 }]), { price: 30 }, 'matchPrice: 4 for 120 = the 30 price');
assertEqual(matchPrice(110 / 4, [{ price: 30 }, { price: 40 }]), null, 'matchPrice: discount not on the list');

// "to" (or "for" + a name) marks the customer, so even brand-new names split without asking.
const noNames = { products: [], customers: [], payments: ['momo', 'cash', 'pay later'] };
assertEqual(
  splitSalePhrase('jollof to Kwame for 120 cedis momo', noNames),
  [{ product: 'jollof', customer: 'Kwame', payment: 'momo', amount: 120 }],
  'splitSalePhrase: "to" marks the customer (new names)'
);
assertEqual(
  splitSalePhrase('body butter set to Kofi Mensah pay later', noNames),
  [{ product: 'body butter set', customer: 'Kofi Mensah', payment: 'pay later' }],
  'splitSalePhrase: multi-word product and customer around "to"'
);
assertEqual(splitSalePhrase('jollof for GHS 120 momo', noNames), [{ product: 'jollof', payment: 'momo', amount: 120 }], 'splitSalePhrase: "for" + amount is not a customer');

// Phone numbers for WhatsApp links: local Ghana numbers get 233 instead of the leading 0.
assertEqual(internationalPhone('055 123 4567'), '233551234567', 'internationalPhone: local with spaces');
assertEqual(internationalPhone('+233 55-123-4567'), '233551234567', 'internationalPhone: already international');
assertEqual(internationalPhone('0551234567'), '233551234567', 'internationalPhone: local');
assertEqual(internationalPhone('12345'), null, 'internationalPhone: too short');
assertEqual(internationalPhone('call me'), null, 'internationalPhone: not a number');
assertEqual(
  whatsappLink('233551234567', 'Hi Kwame, GHS 150 & thanks'),
  'https://wa.me/233551234567?text=Hi%20Kwame%2C%20GHS%20150%20%26%20thanks',
  'whatsappLink: text is URL-encoded'
);
