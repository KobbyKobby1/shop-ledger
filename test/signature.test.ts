import crypto from 'crypto';
import assert from 'assert';
import { isValidSignature } from '../src/whatsapp/signature';

const secret = 'test-secret';
const body = Buffer.from('{"entry":[]}');
const good = 'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex');

assert.ok(isValidSignature(body, good, secret), 'valid signature accepted');
assert.ok(!isValidSignature(Buffer.from('{"entry":[1]}'), good, secret), 'tampered body rejected');
assert.ok(!isValidSignature(body, good, 'wrong-secret'), 'wrong secret rejected');
assert.ok(!isValidSignature(body, undefined, secret), 'missing header rejected');
assert.ok(!isValidSignature(body, 'sha256=abc', secret), 'short signature rejected');
console.log('ok - signature checks');
