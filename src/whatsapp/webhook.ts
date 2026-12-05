import { Router, Request, Response } from 'express';
import dotenv from 'dotenv';
import { sendWhatsAppMessage } from './client';
import { isValidSignature } from './signature';
import { handleIncomingMessage } from '../commands/router';
import { pool } from '../db/pool';
import { touchOwner } from './notify';
import { findBusinessByPhone } from '../db/businesses';
import { handlePhotoMessage } from '../commands/handlers/photo';

dotenv.config();

export const webhookRouter = Router();

/**
 * Meta calls this once, when you first set the webhook URL in the developer
 * console, to confirm you actually own this endpoint.
 */
webhookRouter.get('/', (req: Request, res: Response) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === process.env.WHATSAPP_VERIFY_TOKEN) {
    console.log('Webhook verified successfully.');
    res.status(200).send(challenge);
  } else {
    res.sendStatus(403);
  }
});

/**
 * Every actual incoming WhatsApp message lands here.
 */
webhookRouter.post('/', async (req: Request, res: Response) => {
  const appSecret = process.env.WHATSAPP_APP_SECRET;
  const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;

  // Without this check anyone who finds the URL could post fake messages
  // "from" any owner's number and write records into their business.
  if (!appSecret) {
    console.error('WHATSAPP_APP_SECRET is not set — rejecting webhook POST.');
    res.sendStatus(500);
    return;
  }
  if (!rawBody || !isValidSignature(rawBody, req.get('x-hub-signature-256'), appSecret)) {
    res.sendStatus(401);
    return;
  }

  // Respond to Meta immediately — it expects a fast 200 and will retry
  // (sometimes duplicating messages) if you take too long.
  res.sendStatus(200);

  // One POST can batch several messages; handle them in order.
  for (const entry of req.body?.entry ?? []) {
    for (const change of entry?.changes ?? []) {
      // No messages = a status update (delivered/read) — nothing to do.
      for (const message of change?.value?.messages ?? []) {
        try {
          await processMessage(message);
        } catch (err) {
          console.error('Error handling incoming message:', err);
          // Don't leave the owner wondering whether it was recorded.
          if (message?.from) {
            await sendWhatsAppMessage(
              message.from,
              "Sorry, something went wrong and that wasn't recorded. Please send it again in a minute."
            ).catch((sendErr) => console.error('Could not send error reply:', sendErr));
          }
        }
      }
    }
  }
});

interface IncomingMessage {
  id: string;
  from: string;
  text?: { body?: string };
  // A tapped reply button or list row; its id is the command to run.
  interactive?: { button_reply?: { id: string }; list_reply?: { id: string } };
  // A tapped quick-reply button on a template message (automatic summaries).
  button?: { payload?: string };
  // A photo; its caption names the product it's for (shop page photos).
  image?: { id: string; caption?: string };
}

// A brake per phone number: a busy seller sends a few messages a minute; a
// flood (a script, a stuck phone) would otherwise make us reply, and pay Meta,
// for every one. Over the limit, the sender is told once per window and the
// rest are skipped without a reply.
// ponytail: counts in memory, per server; move to Postgres if several servers run.
const PER_MINUTE = 30;
const PER_HOUR = 300;
let minuteHits = new Map<string, number>();
let hourHits = new Map<string, number>();
setInterval(() => (minuteHits = new Map()), 60_000).unref();
setInterval(() => (hourHits = new Map()), 3_600_000).unref();

/** 'ok', 'warn' (first message over the limit: tell them) or 'drop'. */
export function phoneLimit(phone: string): 'ok' | 'warn' | 'drop' {
  const m = (minuteHits.get(phone) ?? 0) + 1;
  const h = (hourHits.get(phone) ?? 0) + 1;
  minuteHits.set(phone, m);
  hourHits.set(phone, h);
  if (m <= PER_MINUTE && h <= PER_HOUR) return 'ok';
  return m === PER_MINUTE + 1 || h === PER_HOUR + 1 ? 'warn' : 'drop';
}

async function processMessage(message: IncomingMessage) {
  // Meta can deliver the same message more than once; only the first claim wins.
  const { rowCount } = await pool.query(
    'INSERT INTO processed_messages (wamid) VALUES ($1) ON CONFLICT DO NOTHING',
    [message.id]
  );
  if (rowCount === 0) return;

  const from = message.from; // e.g. "233551234567"
  const limit = phoneLimit(from);
  if (limit === 'drop') return;
  if (limit === 'warn') {
    await sendWhatsAppMessage(
      from,
      "You're sending messages faster than I can keep up with, so I've paused for a moment. That last message wasn't recorded: please wait a minute, then send it again."
    );
    return;
  }
  // Opens WhatsApp's 24h window: alerts can go as normal messages until it closes.
  await touchOwner(from);
  const text =
    message.text?.body ??
    message.interactive?.button_reply?.id ??
    message.interactive?.list_reply?.id ??
    message.button?.payload;

  if (message.image?.id) {
    const business = await findBusinessByPhone(from);
    if (business) {
      await sendWhatsAppMessage(from, await handlePhotoMessage(business, message.image.id, message.image.caption ?? ''));
      return;
    }
  }

  if (!text) {
    await sendWhatsAppMessage(
      from,
      'I can read text messages for now. Send HELP to see what I understand.'
    );
    return;
  }

  const reply = await handleIncomingMessage(from, text);
  await sendWhatsAppMessage(from, reply);
}
