import { supportLink } from '../../web/landing';
import { CommandHandler } from '../types';

/** SUPPORT -> how to reach a person: the support WhatsApp number and email. */
export const handleSupport: CommandHandler = async () => {
  const wa = supportLink();
  const email = process.env.SUPPORT_EMAIL?.trim();
  if (!wa && !email) return "I'm a bot, so a person isn't available here yet. Send HELP to see everything I can do.";
  return [
    "I'm a bot. To talk to a person on the Shop Ledger team:",
    wa ? `WhatsApp: ${wa}` : null,
    email ? `Email: ${email}` : null,
    '',
    'Tell them your shop name and what went wrong; a screenshot helps.',
  ]
    .filter((l) => l !== null)
    .join('\n');
};
