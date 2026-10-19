import express from 'express';
import dotenv from 'dotenv';
import { webhookRouter } from './whatsapp/webhook';
import { startSummaryScheduler } from './reports/scheduler';
import { paymentsRouter } from './payments/routes';
import { shopRouter } from './payments/shop';
import { landingPage } from './web/landing';

dotenv.config();

const app = express();
// Keep the raw bytes too — the webhook signature is an HMAC of the exact body.
app.use(
  express.json({
    verify: (req, _res, buf) => {
      (req as typeof req & { rawBody?: Buffer }).rawBody = buf;
    },
  })
);

app.get('/health', (_req, res) => res.json({ status: 'ok' }));

// Meta calls this same path for both the GET verification handshake
// and every POST'd incoming message.
app.use('/webhook', webhookRouter);

// Customer payment pages (/p/<code>) and Paystack's webhook (/paystack/webhook).
app.use(paymentsRouter);
// Sellers' shop pages (/s/<slug>).
app.use(shopRouter);

// The public home page: what it is, pricing, and a Start button into WhatsApp.
app.get('/', (_req, res) => res.send(landingPage()));
app.get('/favicon.ico', (_req, res) => res.sendStatus(204));

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
app.listen(PORT, () => {
  console.log(`Shop Ledger listening on port ${PORT}`);
  console.log(`Webhook URL to register with Meta: https://<your-domain>/webhook`);
  startSummaryScheduler();
});
