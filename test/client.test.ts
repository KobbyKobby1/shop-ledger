import assert from 'assert';
import { messageContent } from '../src/whatsapp/client';
import { afterRecord } from '../src/commands/types';

// The router imports the DB pool, which needs a URL to construct (it never
// connects here), so set one before requiring it.
process.env.DATABASE_URL ??= 'postgresql://unused@localhost/unused';
const { HELP_TEXT, MENU } = require('../src/commands/router');

const plain = messageContent({ text: 'hi' }) as any;
assert.equal(plain.type, 'text', 'no options -> plain text');

const buttons = messageContent(afterRecord('Sale recorded', 'sale', 12)) as any;
assert.equal(buttons.interactive.type, 'button', '2 options -> reply buttons');
assert.equal(buttons.interactive.action.buttons[0].reply.id, 'UNDO sale 12', 'Undo targets the exact record');
for (const b of buttons.interactive.action.buttons) {
  assert.ok(b.reply.title.length <= 20, `button title <= 20 chars: ${b.reply.title}`);
}

const tooLong = messageContent({ text: 'x'.repeat(1025), options: [{ id: 'A', title: 'A' }] }) as any;
assert.equal(tooLong.type, 'text', 'body over 1024 chars -> plain text fallback');

// The HELP menu must fit WhatsApp's list limits, or Meta rejects the whole message.
assert.ok(HELP_TEXT.length <= 1024, `HELP text fits an interactive body (${HELP_TEXT.length} chars)`);
assert.ok(MENU.length <= 10, 'menu has at most 10 rows');
for (const row of MENU) assert.ok(row.title.length <= 24, `menu row title <= 24 chars: ${row.title}`);
const list = messageContent({ text: HELP_TEXT, options: MENU }) as any;
assert.equal(list.interactive.type, 'list', '4+ options -> list menu');

console.log('ok - WhatsApp message payloads');
