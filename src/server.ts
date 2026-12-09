import express from 'express';
import path from 'path';
import dotenv from 'dotenv';
import { webhookRouter } from './whatsapp/webhook';
import { startSummaryScheduler } from './reports/scheduler';
import { paymentsRouter } from './payments/routes';
import { shopRouter } from './payments/shop';
import { postLimiter } from './payments/limit';
import { landingPage } from './web/landing';
import { plansPage, checkPage } from './web/plans';
import { dataDeletionPage, privacyPage, termsPage } from './web/legal';
import { devChatRouter } from './web/devchat';
import { shopFixturesRouter } from './web/shop-fixtures';
import { securityHeaders } from './web/headers';
import { isLocalSetup } from './whatsapp/client';
import { pool } from './db/pool';
import { installErrorAlerts } from './ops/alerts';

dotenv.config();
installErrorAlerts(); // errors also go to ALERT_WEBHOOK_URL, if set

const app = express();
app.disable('x-powered-by'); // don't advertise the framework
app.use(securityHeaders((process.env.PUBLIC_URL ?? '').startsWith('https://')));
// Behind Render or another proxy, TRUST_PROXY=1 makes req.ip the visitor's
// address (from X-Forwarded-For) rather than the proxy's. Leave it unset when
// nothing sits in front of the app, or visitors could fake their address.
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);
// Keep the raw bytes too — the webhook signature is an HMAC of the exact body.
app.use(
  express.json({
    verify: (req, _res, buf) => {
      (req as typeof req & { rawBody?: Buffer }).rawBody = buf;
    },
  })
);

// public/: the link-preview image (og.png). Same folder from src/ and from dist/.
app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: '1d' }));

app.get('/health', (_req, res) => res.json({ status: 'ok' }));

// Meta calls this same path for both the GET verification handshake
// and every POST'd incoming message.
app.use('/webhook', webhookRouter);

// A high per-address limit on the public forms; see payments/limit.ts.
app.use(['/p', '/s', '/help'], postLimiter());
// The page customers return to after paying asks Paystack about the payment
// and can show a refund case's private link: limit how often it can be hit.
app.use(/^\/p\/[^/]+\/done$/, postLimiter(30, 60_000, ['GET']));

// Customer payment pages (/p/<code>) and Paystack's webhook (/paystack/webhook).
app.use(paymentsRouter);
// Sellers' shop pages (/s/<slug>).
app.use(shopRouter);

// The public home page: what it is, pricing, and a Start button into WhatsApp.
app.get('/', (_req, res) => res.send(landingPage()));
app.get('/privacy', (_req, res) => res.send(privacyPage()));
app.get('/terms', (_req, res) => res.send(termsPage()));
app.get('/data-deletion', (_req, res) => res.send(dataDeletionPage()));
app.get('/plans', (_req, res) => res.send(plansPage()));
app.get('/check', (_req, res) => res.send(checkPage()));

// The chat simulator (/dev), for testing on your own computer only: anyone
// who can open it can type as any shop. Needs DEV_CHAT=on AND a local setup;
// on a public address it stays off whatever the setting says.
if (process.env.DEV_CHAT === 'on') {
  if (isLocalSetup()) {
    app.use(devChatRouter);
    app.use(shopFixturesRouter); // /dev/shop: the shop page with worst-case test data
    console.warn('⚠️  DEV_CHAT is on: chat simulator at /dev, and NOTHING is sent to WhatsApp. Never use this on a public server.');
  } else {
    console.error('DEV_CHAT=on is ignored: this is not a local setup (NODE_ENV=production or a public PUBLIC_URL). Remove it from the settings.');
  }
}

// A promise nobody caught is a bug: log it, keep serving.
process.on('unhandledRejection', (err) => console.error('Unhandled promise rejection:', err));
// An uncaught exception leaves the process in an unknown state: log it and
// exit, and the host (Render) starts a fresh one.
process.on('uncaughtException', (err) => {
  console.error('Uncaught exception, restarting:', err);
  process.exit(1);
});

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
let timers: NodeJS.Timeout[] = [];
const server = app.listen(PORT, () => {
  console.log(`Shop Ledger listening on port ${PORT}`);
  console.log(`Webhook URL to register with Meta: https://<your-domain>/webhook`);
  timers = startSummaryScheduler();
});

/**
 * Clean stop on deploys and restarts (the host sends SIGTERM): stop taking new
 * requests and jobs, give work already started (a message being recorded,
 * whose 200 went back to Meta first) a few seconds to finish, then close the
 * database connections.
 */
let stopping = false;
function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  console.log(`${signal} received: finishing work in progress, then stopping.`);
  timers.forEach(clearInterval);
  server.close();
  setTimeout(() => {
    pool.end().finally(() => process.exit(0));
  }, 8_000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
