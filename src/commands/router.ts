import { findBusinessByPhone, createBusiness, Business } from '../db/businesses';
import { withTransaction } from '../db/pool';
import { splitCommand } from './parser';
import { handleSale } from './handlers/sale';
import { handleExpense } from './handlers/expense';
import { handleStock } from './handlers/stock';
import { handleDelivery } from './handlers/delivery';
import { handleCustomer } from './handlers/customer';
import { handleReport, handleStatement } from './handlers/report';
import { handleSummary } from './handlers/summary';
import { handleUndo, findLatest, recordExists, undoById, KINDS, Kind, RecordRef } from './handlers/undo';
import { handlePrice } from './handlers/price';
import { handlePaid, handleOwed } from './handlers/credit';
import { handleOwe, handlePaidTo, handleOwing } from './handlers/payables';
import { handleClose } from './handlers/close';
import { handleRemind } from './handlers/remind';
import { handleLink } from './handlers/link';
import { handlePayout } from './handlers/payout';
import { CommandHandler, Reply, ReplyOption } from './types';

const HANDLERS: Record<string, CommandHandler> = {
  SALE: handleSale,
  EXPENSE: handleExpense,
  STOCK: handleStock,
  DELIVERY: handleDelivery,
  CUSTOMER: handleCustomer,
  REPORT: handleReport,
  STATEMENT: handleStatement,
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
  EDIT: handleEdit,
};

// Which command re-records each kind of record, for EDIT.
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
 * The old record is removed only once the new details are valid, via the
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
    return `To fix ${target.kind} #${target.id}, send EDIT then the corrected details, as you'd type them after ${command}. e.g.\nEDIT ${command} #${target.id} 150 | Fried Rice`;
  }

  let removed: string | null = null;
  const reply = await HANDLERS[command](business, details, rawMessage, {
    beforeSave: async () => {
      removed = await undoById(business.id, target);
    },
  });
  // Details invalid (or a "did you mean" question): the old record is untouched.
  if (removed === null) {
    return typeof reply === 'string' ? `Nothing was changed — ${target.kind} #${target.id} is still saved.\n\n${reply}` : reply;
  }
  const r: Reply = typeof reply === 'string' ? { text: reply } : reply;
  return { ...r, text: `✏️ Replaced ${target.kind} #${target.id}\n\n${r.text}` };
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
  STATEMENTS: 'STATEMENT',
  SUMMARIES: 'SUMMARY',
  MENU: 'HELP',
  HI: 'HELP',
  HELLO: 'HELP',
  START: 'HELP',
};

// Tapping a row sends its id as a command. Commands sent without details
// (SALE, EXPENSE...) reply with their format, so those rows double as how-tos.
export const MENU: ReplyOption[] = [
  { id: 'REPORT', title: "Today's report" },
  { id: 'REPORT MENU', title: 'Reports & statements' },
  { id: 'OWED', title: 'Who owes me' },
  { id: 'PRICE', title: 'My prices' },
  { id: 'UNDO', title: 'Undo last record' },
  { id: 'EDIT', title: 'How to fix a record' },
  { id: 'SALE', title: 'How to record a sale' },
  { id: 'EXPENSE', title: 'How to add an expense' },
  { id: 'STOCK', title: 'How to update stock' },
  { id: 'DELIVERY', title: 'How to add a delivery' },
];

export const HELP_TEXT = `Shop Ledger: just type what happened, e.g.
sold 3 jollof to Kwame for 90 momo
sold 2 jollof to Ama credit
e 80 gas refill

Prices: PRICE jollof 30 40 50 (PRICE lists them)
Stock: STOCK ADD 20 jollof, STOCK REMOVE 2 jollof
Owed to you: OWED, PAID Kwame 50, REMIND Kwame
Get paid: LINK 2 jollof (set up first: PAYOUT MTN 0551234567)
You owe: OWE Mama Ngozi 500 | flour, PAID TO Mama Ngozi 200, OWING
Deliveries: DELIVERY | Kwame | East Legon | 0551234567 | 40
Customers: CUSTOMER ADD Ama 0551234567
End of day: CLOSE 820 (cash you counted)
Reports: REPORT, REPORT MONTH, REPORT 1/9 - 30/9
Statement PDF: STATEMENT 1/9 - 30/9
Auto summaries: SUMMARY
Mistakes: UNDO, or EDIT with the right details`;

const HELP: Reply = { text: HELP_TEXT, options: MENU };

/**
 * Entry point called by the webhook for every incoming text message (or
 * tapped button, whose id arrives here as text). Handles first-time
 * registration, then dispatches to the right command handler based on the
 * first word of the message.
 */
export async function handleIncomingMessage(from: string, text: string): Promise<string | Reply> {
  const business = await findBusinessByPhone(from);

  if (!business) {
    const { command, rest } = splitCommand(text);
    if (command === 'REGISTER' && rest) {
      const newBusiness = await createBusiness(from, rest);
      return { ...HELP, text: `Welcome, ${newBusiness.name}! Your Shop Ledger account is set up.\n\n${HELP_TEXT}` };
    }
    return `Hi! To get started, tell me your business name like this:\nREGISTER My Shop Name`;
  }

  const { command: typed, rest } = splitCommand(text);
  const command = ALIASES[typed] ?? typed;

  if (command === 'HELP') {
    return HELP;
  }
  if (command === 'REGISTER') {
    return `You're already registered as ${business.name}. Send HELP to see what you can do.`;
  }

  const handler = HANDLERS[command];
  if (!handler) {
    return { text: `I didn't recognize "${typed}". Pick from the menu, or send HELP for all commands.`, options: MENU };
  }

  try {
    // One transaction per command: a sale's stock change and its record, or
    // EDIT's remove-old + save-new, are kept together or not at all.
    return await withTransaction(() => handler(business, rest, text));
  } catch (err) {
    console.error(`Error in ${command} handler:`, err);
    return `Sorry, something went wrong recording that. Please try again, or check the format with HELP.`;
  }
}
