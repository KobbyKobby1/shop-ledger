import express from 'express';
import path from 'path';
import dotenv from 'dotenv';
import { webhookRouter } from './whatsapp/webhook';
import { startSummaryScheduler } from './reports/scheduler';
import { paymentsRouter } from './payments/routes';
import { shopRouter } from './payments/shop';
import { postLimiter } from './payments/limit';
import { landingPage } from './web/landing';
import { privacyPage, termsPage } from './web/legal';
import { devChatRouter } from './web/devchat';

dotenv.config();

const app = express();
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
app.use(['/p', '/s'], postLimiter());

// Customer payment pages (/p/<code>) and Paystack's webhook (/paystack/webhook).
app.use(paymentsRouter);
// Sellers' shop pages (/s/<slug>).
app.use(shopRouter);

// The public home page: what it is, pricing, and a Start button into WhatsApp.
app.get('/', (_req, res) => res.send(landingPage()));
app.get('/privacy', (_req, res) => res.send(privacyPage()));
app.get('/terms', (_req, res) => res.send(termsPage()));
app.get('/favicon.ico', (_req, res) => res.sendStatus(204));

// The chat simulator (/dev), for testing on your own computer only: anyone
// who can open it can type as any shop. Off unless DEV_CHAT=on.
if (process.env.DEV_CHAT === 'on') {
  app.use(devChatRouter);
  console.warn('⚠️  DEV_CHAT is on: chat simulator at /dev, and NOTHING is sent to WhatsApp. Never use this on a public server.');
}

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
app.listen(PORT, () => {
  console.log(`Shop Ledger listening on port ${PORT}`);
  console.log(`Webhook URL to register with Meta: https://<your-domain>/webhook`);
  startSummaryScheduler();
});
