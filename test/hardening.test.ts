import assert from 'assert';
import { isLocalSetup } from '../src/whatsapp/client';
import { securityHeaders } from '../src/web/headers';

// The chat simulator (and its "send nothing to WhatsApp" switch) only works locally.
assert.equal(isLocalSetup({}), true, 'no PUBLIC_URL = local');
assert.equal(isLocalSetup({ PUBLIC_URL: 'http://localhost:3000' }), true);
assert.equal(isLocalSetup({ PUBLIC_URL: 'http://127.0.0.1:3000' }), true);
assert.equal(isLocalSetup({ PUBLIC_URL: 'http://shop.test' }), true);
assert.equal(isLocalSetup({ PUBLIC_URL: 'https://shopledger.app' }), false, 'a public address is never local');
assert.equal(isLocalSetup({ PUBLIC_URL: 'https://shop-ledger.onrender.com' }), false);
assert.equal(isLocalSetup({ PUBLIC_URL: 'https://localhost.evil.com' }), false, 'a look-alike host is not local');
assert.equal(isLocalSetup({ NODE_ENV: 'production', PUBLIC_URL: 'http://localhost:3000' }), false, 'production is never local');
assert.equal(isLocalSetup({ PUBLIC_URL: 'not a url' }), false);

// Protective headers on every response; HSTS only over https.
const headersFor = (https: boolean) => {
  const set: Record<string, string> = {};
  let passed = false;
  securityHeaders(https)({} as any, { setHeader: (k: string, v: string) => (set[k] = v) } as any, () => (passed = true));
  return { set, passed };
};
const plain = headersFor(false);
assert.ok(plain.passed);
assert.equal(plain.set['X-Frame-Options'], 'DENY', 'pages cannot be framed by other sites');
assert.equal(plain.set['Content-Security-Policy'], "frame-ancestors 'none'");
assert.equal(plain.set['X-Content-Type-Options'], 'nosniff');
assert.ok(!plain.set['Strict-Transport-Security'], 'no HSTS on plain http (local)');
assert.ok(headersFor(true).set['Strict-Transport-Security'], 'HSTS over https');

// Contact numbers: written either way in the env, always a working wa.me number and a readable one.
const { contactNumber } = require('../src/web/landing');
const { displayPhone } = require('../src/web/legal');
process.env.SUPPORT_WHATSAPP = '024 123 4567';
assert.equal(contactNumber('SUPPORT_WHATSAPP'), '233241234567', 'local 0… number becomes 233…');
process.env.SUPPORT_WHATSAPP = '+233 24 123 4567';
assert.equal(contactNumber('SUPPORT_WHATSAPP'), '233241234567');
delete process.env.SUPPORT_WHATSAPP;
assert.equal(contactNumber('SUPPORT_WHATSAPP'), null);
assert.equal(displayPhone('233241234567'), '+233 24 123 4567');

// Per-phone brake on the bot: 30 a minute is fine, the 31st gets one notice, the rest are skipped.
const { phoneLimit } = require('../src/whatsapp/webhook');
const outcomes = Array.from({ length: 33 }, () => phoneLimit('233550000777'));
assert.ok(outcomes.slice(0, 30).every((o: string) => o === 'ok'), '30 messages a minute are fine');
assert.equal(outcomes[30], 'warn', 'the first one over is told why');
assert.deepEqual(outcomes.slice(31), ['drop', 'drop'], 'then skipped without replies');
assert.equal(phoneLimit('233550000776'), 'ok', 'another phone is counted separately');

console.log('ok - simulator guard, security headers, contact numbers, per-phone limit');
