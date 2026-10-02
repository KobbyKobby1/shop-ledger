import crypto from 'crypto';

/**
 * Checks Meta's X-Hub-Signature-256 header ("sha256=<hex HMAC of the raw body
 * keyed with the app secret>"), proving the webhook POST really came from Meta.
 */
export function isValidSignature(rawBody: Buffer, header: string | undefined, appSecret: string): boolean {
  if (!header?.startsWith('sha256=')) return false;
  const given = Buffer.from(header.slice('sha256='.length));
  const expected = Buffer.from(crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex'));
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}
