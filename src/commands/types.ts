import { Business } from '../db/businesses';

/**
 * A tappable choice shown under a reply. `id` is the command text it sends
 * back when tapped (e.g. "REPORT"), so taps go through the same router as
 * typed commands. WhatsApp limits: id 256 chars, button title 20, list row title 24.
 */
export interface ReplyOption {
  id: string;
  title: string;
  description?: string;
}

/** Up to 3 options show as buttons; more show as a "Menu" list (max 10). */
export interface Reply {
  text: string;
  options?: ReplyOption[];
  /** A file sent right after the text, e.g. a statement PDF. */
  document?: { filename: string; data: Buffer; caption?: string; mimeType?: string };
  /**
   * A message meant to be forwarded (e.g. to the owner's WhatsApp status): sent
   * last, plain, with no buttons, so WhatsApp lets it be forwarded as it is.
   * With an image, the text is the image's caption.
   */
  forward?: { text: string; image?: { data: Buffer; mimeType: string } };
}

export interface HandlerContext {
  /**
   * Called by record-saving handlers after the input is validated and just
   * before anything is written. EDIT uses it to remove the record being
   * replaced, so invalid new details never cost the owner the old record.
   */
  beforeSave?: () => Promise<void>;
}

/**
 * Every command handler gets the resolved business, the text after the
 * command keyword, the full original message (kept for audit trails, and
 * resent by "did you mean" buttons), and returns the reply for WhatsApp.
 */
export type CommandHandler = (
  business: Business,
  rest: string,
  rawMessage: string,
  ctx?: HandlerContext
) => Promise<string | Reply>;

/**
 * Reply for a saved record: [Undo] (this exact record), any extra buttons,
 * then [Today's report]. WhatsApp allows 3 buttons, so at most one extra.
 */
export function afterRecord(text: string, kind: string, id: string | number, extra: ReplyOption[] = []): Reply {
  return {
    text,
    options: [{ id: `UNDO ${kind} ${id}`, title: 'Undo' }, ...extra, { id: 'REPORT', title: "Today's report" }],
  };
}

/**
 * "You don't have a product called 'fried rce'. Did you mean Fried Rice?"
 * [Yes] resends the original message with the name corrected. When `allowNew`,
 * [No, it's new] resends it with the name in quotes, which skips this check.
 */
export function didYouMean(rawMessage: string, typed: string, match: string, what: string, allowNew: boolean): Reply {
  const text = `You don't have a ${what} called "${typed}". Did you mean ${match}?`;
  const at = rawMessage.indexOf(typed);
  const swap = (s: string) => rawMessage.slice(0, at) + s + rawMessage.slice(at + typed.length);
  const options: ReplyOption[] = [{ id: swap(match), title: 'Yes' }];
  if (allowNew) options.push({ id: swap(`"${typed}"`), title: "No, it's new" });

  if (at === -1 || options.some((o) => o.id.length > 256)) {
    return { text: `${text}\nSend it again with the right name${allowNew ? `, or put a new name in "quotes"` : ''}.` };
  }
  return { text, options };
}
