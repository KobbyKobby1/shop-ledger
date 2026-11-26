import { db } from '../../db/pool';
import { closestMatch, internationalPhone } from '../parser';
import { paystackConfigured, resolveAccount, saveSubaccount, settlementOptions, SettlementOption } from '../../payments/paystack';
import { CommandHandler, Reply } from '../types';

const USAGE = `Where should your customers' payments go? Send your MoMo number or bank account, e.g.
• PAYOUT MTN 0551234567
• PAYOUT Telecel 0201234567
• PAYOUT AirtelTigo 0271234567
• PAYOUT GCB 1234567890 (bank name and account number)`;

// Everyday names for the MoMo networks, mapped to Paystack's codes.
const MOMO: Record<string, string> = {
  mtn: 'MTN', momo: 'MTN', 'mtn momo': 'MTN',
  telecel: 'VOD', vodafone: 'VOD', voda: 'VOD', 'telecel cash': 'VOD', 'vodafone cash': 'VOD',
  airteltigo: 'ATL', 'airtel tigo': 'ATL', airtel: 'ATL', tigo: 'ATL', at: 'ATL', 'at money': 'ATL',
};
const MOMO_NAMES: Record<string, string> = { MTN: 'MTN MoMo', VOD: 'Telecel Cash', ATL: 'AT Money' };

/** "MTN" / "telecel" / "GCB" / "absa" -> a Paystack settlement option, or null. */
async function findProvider(name: string): Promise<SettlementOption | null> {
  const options = await settlementOptions();
  const n = name.trim().toLowerCase();
  if (MOMO[n]) return options.find((o) => o.code === MOMO[n]) ?? null;
  const banks = options.filter((o) => o.type !== 'mobile_money');
  // "GCB" -> "GCB Bank Limited"; "absa" -> "Absa Bank Ghana Ltd"; or a close spelling.
  const starts = banks.filter((b) => b.name.toLowerCase().startsWith(n) || b.name.toLowerCase().split(/\s+/)[0] === n);
  if (starts.length === 1) return starts[0];
  const close = closestMatch(name, banks.map((b) => b.name));
  return close ? banks.find((b) => b.name === close)! : null;
}

const mask = (n: string) => (n.length > 6 ? `${n.slice(0, 3)}•••${n.slice(-4)}` : n);

/**
 * PAYOUT                         -> where link payments are paid out to now
 * PAYOUT <network|bank> <number> -> checks whose account it is and asks to confirm
 * PAYOUT CONFIRM <code> <number> -> (the [Yes] button) saves it as the payout account
 * Link payments are split by Paystack: the vendor's price goes straight to
 * this account; only the service fee goes to the platform.
 */
export const handlePayout: CommandHandler = async (business, rest) => {
  if (!paystackConfigured()) return "Online payments aren't switched on yet. Please try again later, or send SUPPORT.";
  const text = rest.trim();

  if (!text) {
    const { rows } = await db.query<{ payout_label: string | null }>('SELECT payout_label FROM businesses WHERE id = $1', [business.id]);
    return rows[0]?.payout_label
      ? `Your online payments go to *${rows[0].payout_label}*.\nTo change it, send e.g. PAYOUT MTN 0551234567`
      : `You haven't told me where to send your online payments yet.\n\n${USAGE}`;
  }

  // The [Yes, pay me here] button: save it.
  const confirm = text.match(/^confirm\s+(\S+)\s+(\S+)$/i);
  if (confirm) {
    const [, code, number] = confirm;
    const provider = (await settlementOptions()).find((o) => o.code === code);
    if (!provider) return USAGE;
    // The name was shown a moment ago; checking it again is only for the label,
    // so a failed check (e.g. Paystack's test-mode limit) mustn't block saving.
    const accountName = await resolveAccount(number, code).catch(() => null);
    const { rows } = await db.query<{ paystack_subaccount: string | null }>('SELECT paystack_subaccount FROM businesses WHERE id = $1', [business.id]);
    let subaccount: string;
    try {
      subaccount = await saveSubaccount(
        { businessName: business.name, bankCode: code, accountNumber: number, phone: business.owner_whatsapp_number },
        rows[0]?.paystack_subaccount
      );
    } catch (err) {
      console.error('Saving payout account failed:', err);
      return `I couldn't save ${number} as your payout account just now (Paystack didn't accept it). Please try again in a few minutes. If it keeps happening, send SUPPORT.`;
    }
    const label = `${MOMO_NAMES[code] ?? provider.name} ${mask(number)}${accountName ? `, ${accountName}` : ''}`;
    await db.query('UPDATE businesses SET paystack_subaccount = $2, payout_label = $3 WHERE id = $1', [business.id, subaccount, label]);
    return `✅ All set. Your online payments now go straight to *${label}*.\n\nTry it: send LINK 2 jollof to make your first payment link.`;
  }

  // "MTN 0551234567", "Absa Bank 0123456789012"
  const m = text.match(/^(.*?\S)\s+(\+?[\d\s-]{6,})$/);
  if (!m) return USAGE;
  const provider = await findProvider(m[1]);
  if (!provider) return `I don’t recognise "${m[1]}". Use a MoMo network (MTN, Telecel, AirtelTigo) or your bank’s name.\n\n${USAGE}`;
  const momo = provider.type === 'mobile_money';
  // MoMo numbers are sent the local way (0551234567); bank account numbers as typed.
  const digits = m[2].replace(/[\s-]/g, '');
  const number = momo ? (internationalPhone(digits) ? `0${internationalPhone(digits)!.slice(3)}` : null) : /^\d{6,20}$/.test(digits) ? digits : null;
  if (!number) return `"${m[2].trim()}" doesn’t look like a ${momo ? 'MoMo number' : 'bank account number'}.\n\n${USAGE}`;

  let accountName: string;
  try {
    accountName = await resolveAccount(number, provider.code);
  } catch (err) {
    // 429: too many checks (Paystack test mode allows 3 a day), not a wrong number.
    if (/\(429\)/.test(String(err))) return `I can't check account names right now. Please try again in a little while.`;
    return `${MOMO_NAMES[provider.code] ?? provider.name} couldn’t find an account for ${number}. Please check the number and try again.`;
  }
  const reply: Reply = {
    text: `${MOMO_NAMES[provider.code] ?? provider.name} says ${number} belongs to *${accountName}*.\n\nShould your online payments go here?`,
    options: [{ id: `PAYOUT CONFIRM ${provider.code} ${number}`, title: 'Yes, pay me here' }],
  };
  return reply;
};
