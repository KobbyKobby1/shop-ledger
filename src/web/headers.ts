import { NextFunction, Request, Response } from 'express';

/**
 * Standard protective headers on every response:
 * - no other site may show our pages inside a frame (stops a fake site
 *   wrapping the payment page to trick people into paying);
 * - browsers must not guess file types (nosniff);
 * - links to other sites don't carry our full addresses (payment codes);
 * - over https, browsers keep using https for a year (HSTS).
 * A full Content-Security-Policy is left out: the pages use inline styles,
 * a little inline script and Google Fonts; add one if the pages grow.
 */
export function securityHeaders(https: boolean) {
  return (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (https) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    next();
  };
}
