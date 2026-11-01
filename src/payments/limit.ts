import { NextFunction, Request, Response } from 'express';
import { messagePage } from './pages';

/**
 * A last-resort brake on the public forms (shop page, payment page): at most
 * `limit` submits per internet address per minute. Set high on purpose:
 * on Ghana's mobile networks many real customers share one address, so this
 * only stops an obvious automated flood. The real protections are elsewhere:
 * nothing is saved until Pay, repeated Pay taps reuse one checkout, and a sale
 * is recorded only when Paystack confirms the payment.
 * Behind a proxy (Render, a load balancer) set TRUST_PROXY so req.ip is the
 * visitor, not the proxy; otherwise every visitor would share one count.
 * ponytail: counts live in memory, per server; move to Postgres or Redis if
 * several servers ever run.
 */
export function postLimiter(limit = 60, windowMs = 60_000, methods: string[] = ['POST']) {
  let hits = new Map<string, number>();
  setInterval(() => (hits = new Map()), windowMs).unref();
  return (req: Request, res: Response, next: NextFunction) => {
    if (!methods.includes(req.method)) return next();
    const key = req.ip ?? 'unknown';
    const n = (hits.get(key) ?? 0) + 1;
    hits.set(key, n);
    if (n > limit) {
      res.status(429).send(messagePage('Too many tries', 'Please wait a minute, then try again.'));
      return;
    }
    next();
  };
}
