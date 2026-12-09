import { findBusinessByPhone, createBusiness, Business } from '../db/businesses';
import { db, withTransaction } from '../db/pool';
import { claimDraft, draftForContact, findDraftToClaim, MAX_WRONG_CODES, TRIES_PER_NUMBER, wrongCode } from '../db/drafts';
import { notifyAdmin } from '../ops/alerts';
import { splitCommand, closestMatch } from './parser';
import { TIMEZONE } from './dates';
import { handleSale } from './handlers/sale';
import { handleExpense } from './handlers/expense';
import { handleStock } from './handlers/stock';
import { handleDelivery } from './handlers/delivery';
import { handleCustomer } from './handlers/customer';
import { handleReport, handleStatement, handleExport } from './handlers/report';
import { handleReceipt } from './handlers/receipt';
import { handleSummary } from './handlers/summary';
import { handleUndo, findLatest, recordExists, undoById, typedText, KINDS, Kind, RecordRef } from './handlers/undo';
import { handlePrice } from './handlers/price';
import { handlePaid, handleOwed } from './handlers/credit';
import { handleOwe, handlePaidTo, handleOwing } from './handlers/payables';
import { handleClose } from './handlers/close';
import { handleRemind } from './handlers/remind';
import { handleLink } from './handlers/link';
import { handlePayout } from './handlers/payout';
import { handlePromise } from './handlers/promise';
import { handleExceptions } from './handlers/exceptions';
import { handlePlan, handleSubscribe, handleAutorenew } from './handlers/plan';
import { handleShop } from './handlers/shop';
import { handleNewStock } from './handlers/newstock';
import { handlePhoto } from './handlers/photo';
import { handlePost } from './handlers/post';
import { shopsFollowedBy, unsubscribe } from '../db/alerts';
import { handleDelete } from './handlers/delete';
import { handleSupport } from './handlers/support';
import { handleCase } from './handlers/cases';
import { handleStaff } from './handlers/staff';
import { isStaff } from '../payments/cases';
import { PRO_COMMANDS, PRO_WHAT, billingOn, hasPro, periodPrice, priceFor } from '../billing/plan';
import { formatGHS } from './parser';
import { publicUrl } from '../payments/links';
import { CommandHandler, Reply, ReplyOption } from './types';

const HANDLERS: Record<string, CommandHandler> = {
  // A ready-made shop can only go to a number that has none yet.
  CLAIM: async (business) => `This number already runs ${business.name} on Shop Ledger. Send the CLAIM message from the number you want for the new shop.`,
  SALE: handleSale,
  EXPENSE: handleExpense,
  STOCK: handleStock,
  DELIVERY: handleDelivery,
  CUSTOMER: handleCustomer,
  REPORT: handleReport,
  STATEMENT: handleStatement,
  EXPORT: handleExport,
  RECEIPT: handleReceipt,
  SUMMARY: handleSummary,
  UNDO: handleUndo,
  PRICE: handlePrice,
  PAID: handlePaid,
  OWED: handleOwed,
  OWE: handleOwe,
  PAIDTO: handlePaidTo,
  OWING: handleOwing,
  CLOSE: handleClose,
  REMIND: handleRemind,
  LINK: handleLink,
  PAYOUT: handlePayout,
  PROMISE: handlePromise,
  EXCEPTIONS: handleExceptions,
  PLAN: handlePlan,
  SUBSCRIBE: handleSubscribe,
  AUTORENEW: handleAutorenew,
  SHOP: handleShop,
  NEW: handleNewStock,
  PHOTO: handlePhoto,
  POST: handlePost,
  DELETE: handleDelete,
  SUPPORT: handleSupport,
  CASE: handleCase,
  EDIT: handleEdit,
};

// Which command re-records each kind of record, for EDIT.
// What a corrected record looks like after "EDIT <KIND> #id", when we can't show the original.
const EDIT_EXAMPLE: Record<string, string> = {
  SALE: '2 jollof to Ama for 60 momo',
  EXPENSE: '80 gas refill',
  STOCK: 'ADD 20 jollof',
  DELIVERY: 'Kwame | East Legon | 0551234567 | 40',
  PAID: 'Kwame 50',
  OWE: 'Mama Ngozi 500 | flour',
  PAIDTO: 'Mama Ngozi 200',
};

const COMMAND_FOR_KIND: Record<Kind, string> = {
  sale: 'SALE',
  expense: 'EXPENSE',
  stock: 'STOCK',
  delivery: 'DELIVERY',
  payment: 'PAID',
  bill: 'OWE',
  payout: 'PAIDTO',
};

// "sale #231 ..." targets record 231. The "#" is required: in "sale 150 | rice"
// the 150 is the new amount, not a record id.
const EDIT_TARGET = new RegExp(String.raw`^(${KINDS.join('|')})\b\s*(?:#(\d+)\b)?\s*([\s\S]*)$`, 'i');

/**
 * EDIT <details>              -> replaces your last record with these details
 * EDIT <kind> <details>       -> replaces your last record of that kind
 * EDIT <kind> #<id> <details> -> replaces that record, e.g. EDIT SALE #231 150 | Fried Rice
 * The details are whatever you'd send after the command (SALE, EXPENSE...).
 * The old record is voided (kept, marked replaced) only once the new details are valid, via the
 * handler's beforeSave hook, so a typo in the fix never loses the original.
 * The router runs this in one transaction, so if saving the new record fails
 * after the old one was removed, the removal is rolled back too.
 */
async function handleEdit(business: Business, rest: string, rawMessage: string): Promise<string | Reply> {
  const m = rest.match(EDIT_TARGET);
  const kind = m ? (m[1].toLowerCase() as Kind) : undefined;
  const details = (m ? m[3] : rest).trim();

  const target: RecordRef | null = m?.[2] ? { kind: kind!, id: m[2] } : await findLatest(business.id, kind);
  if (!target) return kind ? `You have no ${kind} records yet.` : 'Nothing to edit — you have no records yet.';
  if (!(await recordExists(business.id, target))) return `Couldn't find ${target.kind} #${target.id}.`;

  const command = COMMAND_FOR_KIND[target.kind];
  if (!details) {
    // Show it the way they typed it, so they only have to change what's wrong.
    const raw = await typedText(business.id, target);
    const typed = raw ? splitCommand(raw) : null;
    const asTyped = typed && (ALIASES[typed.command] ?? typed.command) === command ? typed.rest : null;
    const head = `EDIT ${target.kind.toUpperCase()} #${target.id}`;
    return asTyped
      ? `Here’s ${target.kind} #${target.id} as you recorded it:\n${raw}\n\nSend the corrected version starting with *${head}*, e.g.\n${head} ${asTyped}`
      : `Send the corrected ${target.kind} starting with *${head}*, the way you’d normally type it. e.g.\n${head} ${EDIT_EXAMPLE[command] ?? '…'}`;
  }

  let removed: string | null = null;
  const reply = await HANDLERS[command](business, details, rawMessage, {
    beforeSave: async () => {
      removed = await undoById(business.id, target, 'edit');
    },
  });
  // Details invalid (or a "did you mean" question): the old record is untouched.
  if (removed === null) {
    return typeof reply === 'string' ? `Nothing was changed — ${target.kind} #${target.id} is still saved.\n\n${reply}` : reply;
  }
  const r: Reply = typeof reply === 'string' ? { text: reply } : reply;
  return { ...r, text: `Replaced ${target.kind} #${target.id}\n\n${r.text}` };
}

// Short or everyday words people type instead of the full command keyword.
const ALIASES: Record<string, string> = {
  S: 'SALE',
  SOLD: 'SALE',
  SELL: 'SALE',
  E: 'EXPENSE',
  SPENT: 'EXPENSE',
  R: 'REPORT',
  U: 'UNDO',
  DEBTS: 'OWED',
  DEBTORS: 'OWED',
  CREDITORS: 'OWING',
  CHASE: 'REMIND',
  PAYLINK: 'LINK',
  FIX: 'EDIT',
  PROBLEMS: 'EXCEPTIONS',
  X: 'EXCEPTIONS',
  PROMISED: 'PROMISE',
  RENEW: 'SUBSCRIBE',
  STORE: 'SHOP',
  HUMAN: 'SUPPORT',
  CASES: 'CASE',
  AGENT: 'SUPPORT',
  CONTACT: 'SUPPORT',
  STOREFRONT: 'SHOP',
  NEWS: 'NEW',
  PHOTOS: 'PHOTO',
  PICTURE: 'PHOTO',
  ANNOUNCE: 'NEW',
  CAPTION: 'POST',
  STATUS: 'POST',
  STATEMENTS: 'STATEMENT',
  CSV: 'EXPORT',
  RECEIPTS: 'RECEIPT',
  SUMMARIES: 'SUMMARY',
};

// Tapping a row sends its id as a command. Commands sent without details
// (SALE, EXPENSE...) reply with their format, so those rows double as how-tos.
export const MENU: ReplyOption[] = [
  { id: 'REPORT', title: "Today's report" },
  { id: 'EXCEPTIONS', title: 'Needs attention' },
  { id: 'OWED', title: 'Who owes me' },
  { id: 'SALE', title: 'Record a sale' },
  { id: 'EXPENSE', title: 'Add an expense' },
  { id: 'REPORT MENU', title: 'Reports & statements' },
  { id: 'PRICE', title: 'My prices' },
  { id: 'SHOP', title: 'My shop page' },
  { id: 'UNDO', title: 'Fix a mistake' },
  { id: 'PLAN', title: 'My plan' },
];

export const HELP_TEXT = `*Here's everything I can do*
Just tell me what happened, the way you'd tell a friend:
• sold 3 jollof to Kwame for 90 momo
• sold 2 jollof to Ama credit
• e 80 gas refill

*Customers who owe you*
OWED · PAID Kwame 50 · REMIND Kwame · PROMISE Kwame friday

*Money you owe suppliers*
OWE Mama Ngozi 500 | flour · PAID TO Mama Ngozi 200

*Prices and stock*
PRICE jollof 30 40 50 · STOCK ADD 20 jollof

*Get paid by MoMo*
PAYOUT MTN 0551234567, then LINK 2 jollof · SHOP (your shop page)
NEW black sneakers (tell customers who asked for your news)
Send a photo with a product's name as the caption to show it on your shop page
POST (a ready post for your status) · POST sneakers

*Reports*
REPORT · REPORT MONTH · STATEMENT 1/9 - 30/9 · EXPORT · RECEIPT 231

*Everything else*
CLOSE 820 (end-of-day cash check) · EXCEPTIONS · DELIVERY
UNDO (fix a mistake) · PLAN · SUPPORT (talk to a person)`;

const HELP: Reply = { text: HELP_TEXT, options: MENU };

// Greetings get a short hello and the menu; HELP gets the full guide.
const GREETINGS = new Set(['HI', 'HELLO', 'HEY', 'HY', 'HELO', 'HIYA', 'MORNING', 'AFTERNOON', 'EVENING', 'GOOD', 'START', 'MENU']);

function greeting(business: Business): Reply {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, hour: 'numeric', hour12: false }).format(new Date()));
  const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  return {
    text: `${hello}, ${business.name}!\nWhat would you like to do? Pick from the menu, or just tell me what happened, like:\nsold 3 jollof to Kwame for 90 momo`,
    options: MENU,
  };
}

// Sign-up: the shop's name must not look like a command or a greeting.
const COMMAND_WORDS = new Set([...Object.keys(HANDLERS), ...Object.keys(ALIASES), ...GREETINGS, 'HELP', 'REGISTER', 'CLAIM']);
const ONBOARDING_HOURS = 24;

/** Why a shop name won't do, or null if it's fine. */
export function shopNameProblem(name: string): string | null {
  if (!name) return "What's your shop called? Just send the name, e.g. Mama Akos Kitchen";
  if (name.length > 60) return 'That name is a bit long. Send a shorter one (60 letters at most).';
  if (COMMAND_WORDS.has(splitCommand(name).command)) return "What's your shop called? Send just the name, e.g. Mama Akos Kitchen";
  return null;
}

async function welcome(phone: string, name: string): Promise<Reply> {
  const business = await createBusiness(phone, name);
  await db.query('DELETE FROM conversation_state WHERE phone = $1', [phone]);
  const price = priceFor(business);
  const trial =
    billingOn() && price !== null
      ? `\nYou have *14 days of Pro free*, with everything included. After that you choose: keep Pro (from ${formatGHS(periodPrice(price, 'week'))} a week) or stay on Free. Recording sales, debts and reports is free for good.\n`
      : '';
  return {
    text: [
      `Welcome, ${business.name}! Your Shop Ledger is ready.`,
      trial,
      "Record your first sale the way you'd tell a friend:",
      'sold 2 jollof to Ama for 60 momo',
      '',
      "I'll remember the price and the customer, and keep track of who owes you. Every evening at 8pm I'll send you the day's report (SUMMARY OFF stops it). To take MoMo payments straight to your account, tap Get paid by MoMo.",
    ].join('\n'),
    options: [
      { id: 'SALE', title: 'Record a sale' },
      { id: 'PAYOUT', title: 'Get paid by MoMo' },
      { id: 'HELP', title: 'All commands' },
    ],
  };
}

/**
 * A seller claiming the shop page we made for them. Who may claim it:
 * - a draft made with the seller's WhatsApp number goes only to that number
 *   (Meta vouches for the number every message comes from);
 * - a draft without one needs the code that went only in our private message
 *   (an Instagram DM), never on the page; 5 wrong codes lock it.
 * "CLAIM kofi-kicks" (the page's button) or "CLAIM K7M2QX" (the code itself).
 */
async function claimShop(phone: string, arg: string): Promise<string | Reply> {
  if (!arg.trim()) return 'Send CLAIM and the code from the message we sent you, e.g.\nCLAIM K7M2QX';
  const draft = await findDraftToClaim(arg);
  if (!draft) return `I can't find a shop called "${arg.trim()}". Check the link or code in the message we sent you.`;
  if (draft.claimed) return 'That shop has already been claimed. If it’s yours and you didn’t claim it, reply here and we’ll sort it out.';
  if (draft.locked) return 'That shop is locked after too many wrong codes. Reply to our message and we’ll sort it out.';
  if (draft.contact) {
    if (draft.contact !== phone) {
      notifyAdmin(`Claim refused: ${phone} tried to claim ${draft.name} (/s/${draft.slug}), which is kept for ${draft.contact}.`);
      return `${draft.name} can only be claimed from the seller's own WhatsApp number. If that's you on another number, reply to our message.`;
    }
    return finishClaim(phone, draft.id, draft.name);
  }
  if (draft.code === arg.trim().toUpperCase()) return finishClaim(phone, draft.id, draft.name);
  // A number that used up its tries waits a day; asking again doesn't reset them.
  const { rows: before } = await db.query<{ kind: string; ref_id: string }>(
    `SELECT kind, ref_id FROM conversation_state WHERE phone = $1 AND kind IN ('claim', 'claim-blocked') AND expires_at > now()`,
    [phone]
  );
  const same = before[0] && before[0].ref_id.split(':')[0] === String(draft.id) ? before[0] : null;
  if (same?.kind === 'claim-blocked') return 'Too many wrong codes from this number. Reply to our message on Instagram and we’ll help you claim it.';
  if (same) return `To claim ${draft.name}, send the 6-character code from the message we sent you on Instagram.`;
  await db.query(
    `INSERT INTO conversation_state (phone, kind, ref_id, expires_at) VALUES ($1, 'claim', $2, now() + interval '30 minutes')
     ON CONFLICT (phone) DO UPDATE SET kind = EXCLUDED.kind, ref_id = EXCLUDED.ref_id, expires_at = EXCLUDED.expires_at`,
    [phone, `${draft.id}:0`]
  );
  return `To claim ${draft.name}, send the 6-character code from the message we sent you on Instagram.`;
}

/** The code typed after "CLAIM kofi-kicks". `state` is "<draft id>:<wrong tries from this number>". */
async function claimCodeReply(phone: string, state: string, text: string): Promise<string | Reply> {
  const [draftId, triedText] = state.split(':');
  const tried = Number(triedText) || 0;
  const { rows } = await db.query<{ id: string; code: string; name: string; slug: string }>(
    'SELECT id, code, name, slug FROM shop_drafts WHERE id = $1 AND claimed_at IS NULL AND locked_at IS NULL',
    [draftId]
  );
  const draft = rows[0];
  const done = () => db.query('DELETE FROM conversation_state WHERE phone = $1', [phone]);
  if (!draft) {
    await done();
    return 'That shop can’t be claimed any more. Reply to our message if it’s yours.';
  }
  const typed = text.trim().toUpperCase().replace(/^CLAIM\s+/, '').replace(/\s+/g, '');
  if (typed === draft.code) return finishClaim(phone, Number(draft.id), draft.name);
  const lockedNow = await wrongCode(Number(draft.id));
  const left = TRIES_PER_NUMBER - (tried + 1);
  if (lockedNow) {
    await done();
    notifyAdmin(`Shop locked after ${MAX_WRONG_CODES} wrong codes: ${draft.name} (/s/${draft.slug}), last from ${phone}.`);
    return 'That’s not the code, and the shop is now locked to keep it safe. Reply to our message and we’ll sort it out.';
  }
  if (left <= 0) {
    await db.query(`UPDATE conversation_state SET kind = 'claim-blocked', expires_at = now() + interval '1 day' WHERE phone = $1`, [phone]);
    notifyAdmin(`${phone} sent ${TRIES_PER_NUMBER} wrong codes for ${draft.name} (/s/${draft.slug}).`);
    return 'That’s not the code either. Reply to our message on Instagram and we’ll help you claim it.';
  }
  await db.query(`UPDATE conversation_state SET ref_id = $2 WHERE phone = $1`, [phone, `${draft.id}:${tried + 1}`]);
  return `That’s not the code. Check our message on Instagram and send it again (${left} ${left === 1 ? 'try' : 'tries'} left).`;
}

async function finishClaim(phone: string, draftId: number, name: string): Promise<string | Reply> {
  const result = await claimDraft(phone, draftId);
  if (!result.ok) {
    if (result.reason === 'has-shop') return `This number already runs ${result.shop} on Shop Ledger. Send the claim from the number you want for the new shop.`;
    return `${name} can’t be claimed any more. Reply to our message if it’s yours.`;
  }
  await db.query('DELETE FROM conversation_state WHERE phone = $1', [phone]);
  notifyAdmin(`Shop claimed: ${result.businessName} (/s/${result.slug}) by ${phone}.`);
  const reply = await welcome(phone, result.businessName);
  return {
    ...reply,
    text: [
      `It's yours! ${result.products} ${result.products === 1 ? 'product is' : 'products are'} already on your shop page:`,
      `${publicUrl()}/s/${result.slug}`,
      '',
      'To start taking orders, tell me where to pay you: tap Get paid by MoMo.',
      '',
      reply.text,
    ].join('\n'),
  };
}

/**
 * Someone the bot doesn't know yet. "REGISTER Shop Name" still works; any
 * other first message starts a short chat that asks for the shop's name, and
 * the next message is taken as the name.
 */
async function onboard(phone: string, text: string): Promise<string | Reply> {
  const { command, rest } = splitCommand(text);
  if (command === 'CLAIM') return withTransaction(() => claimShop(phone, rest));
  const { rows: pending } = await db.query<{ ref_id: string }>(
    `SELECT ref_id FROM conversation_state WHERE phone = $1 AND kind = 'claim' AND expires_at > now()`,
    [phone]
  );
  if (pending[0]) return withTransaction(() => claimCodeReply(phone, pending[0].ref_id, text));
  // We made a shop for this number: offer it before asking for a shop name.
  const made = await draftForContact(phone);
  if (made) {
    return {
      text: `Hi! We made a shop page for ${made.name}:\n${publicUrl()}/s/${made.slug}\n\nIt's free, and it's yours if you want it.`,
      options: [{ id: `CLAIM ${made.slug}`, title: 'Claim my shop' }],
    };
  }
  if (command === 'REGISTER' && rest) {
    const problem = shopNameProblem(rest.trim());
    return problem ? problem : welcome(phone, rest.trim());
  }
  const { rows } = await db.query(
    `SELECT 1 FROM conversation_state WHERE phone = $1 AND kind = 'onboarding' AND expires_at > now()`,
    [phone]
  );
  if (rows.length) {
    const name = text.trim().replace(/^(it'?s|its|my shop is|the name is|name:?)\s+/i, '').replace(/[.!]+$/, '');
    const problem = shopNameProblem(name);
    return problem ?? welcome(phone, name);
  }
  await db.query(
    `INSERT INTO conversation_state (phone, kind, expires_at) VALUES ($1, 'onboarding', now() + make_interval(hours => $2))
     ON CONFLICT (phone) DO UPDATE SET kind = EXCLUDED.kind, ref_id = NULL, expires_at = EXCLUDED.expires_at`,
    [phone, ONBOARDING_HOURS]
  );
  return [
    'Welcome to Shop Ledger',
    'I keep your shop\'s records right here in the chat: sales, debts, stock and MoMo payments, with reports whenever you ask. Your pay links and shop page work wherever you sell, from Instagram to TikTok.',
    '',
    // Links on their own lines: brackets or a full stop right after a link get swallowed into it.
    'By continuing you agree to our terms and privacy policy:',
    `${publicUrl()}/terms`,
    `${publicUrl()}/privacy`,
    '',
    "What's your shop called?",
  ].join('\n');
}

/**
 * A message from someone who gets a shop's new-stock alerts and isn't a shop
 * themselves: they're usually replying to the alert ("is it in size 42?"),
 * which this number can't answer. Point them to the shop, and let STOP stop
 * every alert. Null when they don't follow any shop, or are signing up.
 */
async function customerReply(phone: string, command: string): Promise<string | null> {
  const shops = await shopsFollowedBy(phone);
  if (!shops.length) return null;
  if (['STOP', 'UNSUBSCRIBE', 'STOPALL', 'OPTOUT'].includes(command)) {
    const stopped = await unsubscribe(phone);
    return `Done. You won't get new-stock messages from ${stopped.join(', ')} any more.`;
  }
  if (command === 'REGISTER') return null;
  const { rows } = await db.query(`SELECT 1 FROM conversation_state WHERE phone = $1 AND kind = 'onboarding' AND expires_at > now()`, [phone]);
  if (rows.length) return null;
  return [
    "This number only sends updates from shops you've bought from, so it can't answer questions. To ask the shop, message them directly:",
    ...shops.slice(0, 5).map((s) => `${s.name}: https://wa.me/${s.owner}`),
    '',
    'Reply STOP to stop all these updates. Selling something yourself? Send REGISTER and your shop name to get your own Shop Ledger.',
  ].join('\n');
}

/**
 * Entry point called by the webhook for every incoming text message (or
 * tapped button, whose id arrives here as text). Handles first-time
 * registration, then dispatches to the right command handler based on the
 * first word of the message.
 */
export async function handleIncomingMessage(from: string, text: string): Promise<string | Reply> {
  // Shop Ledger staff (STAFF_WHATSAPP) handle refund cases; their numbers needn't be shops.
  const first = splitCommand(text);
  if (first.command === 'STAFF' && isStaff(from)) {
    try {
      return await handleStaff(first.rest);
    } catch (err) {
      console.error('Error in STAFF command:', err);
      return 'Sorry, that staff command failed. Check the server log.';
    }
  }

  // A customer tapped "Stop these messages" on a shop's new-stock alert.
  if (first.command === 'STOPALERTS') {
    const id = Number(first.rest.trim());
    const stopped = await unsubscribe(from, Number.isInteger(id) && id > 0 ? id : undefined);
    return stopped.length
      ? `Done. You won't get new-stock messages from ${stopped.join(', ')} any more.`
      : "You're not getting new-stock messages from that shop.";
  }

  const business = await findBusinessByPhone(from);
  if (!business) {
    const reply = await customerReply(from, first.command);
    return reply ?? onboard(from, text);
  }

  const { command: typed, rest } = splitCommand(text);
  const command = ALIASES[typed] ?? typed;

  if (GREETINGS.has(typed)) return greeting(business);
  if (command === 'HELP') {
    return HELP;
  }
  if (command === 'REGISTER') {
    return `You're already set up as ${business.name}. Send HELP to see everything I can do.`;
  }

  const handler = HANDLERS[command];
  if (!handler) {
    // A typo of a command ("esport"): offer the fix with one tap.
    const meant = typed.length >= 3 ? closestMatch(typed, Object.keys(HANDLERS)) : null;
    const fixed = meant ? `${meant}${text.trim().slice(typed.length)}` : null;
    if (meant && fixed!.length <= 256) {
      return { text: `Did you mean *${meant}*?`, options: [{ id: fixed!, title: `Yes, ${meant}`.slice(0, 20) }, { id: 'HELP', title: 'Show me everything' }] };
    }
    return {
      text: `Sorry, I didn't understand "${typed.toLowerCase()}".\nPick from the menu, or tell me what happened, like: sold 2 jollof to Ama for 60 momo`,
      options: MENU,
    };
  }

  // On Free: recording and reports carry on; the Pro features ask to upgrade.
  // Switching automatic reports off never asks for an upgrade: only SUMMARY, and
  // only when OFF is the last word (SUMMARY OFF, SUMMARY DAILY OFF). Nothing else
  // gets past the gate, e.g. "LINK 2 jollof off" still needs Pro.
  const switchingReportsOff = command === 'SUMMARY' && /(^|\s)off$/i.test(rest.trim());
  if (PRO_COMMANDS.has(command) && !hasPro(business) && !switchingReportsOff) {
    return {
      text: `*${PRO_WHAT[command]}* is part of Shop Ledger Pro.\n\nYou're on the Free plan, so recording sales, expenses and debts, reports, reminders and EXPORT all still work. Pro starts at ${formatGHS(periodPrice(priceFor(business)!, 'week'))} a week.`,
      options: [{ id: 'PLAN', title: 'See Pro plans' }],
    };
  }

  try {
    // One transaction per command: a sale's stock change and its record, or
    // EDIT's remove-old + save-new, are kept together or not at all.
    return await withTransaction(() => handler(business, rest, text));
  } catch (err) {
    console.error(`Error in ${command} handler:`, err);
    return `Sorry, something went wrong on my side and nothing was saved. Please try again in a moment. If it keeps happening, send SUPPORT.`;
  }
}
