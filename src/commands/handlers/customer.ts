import { findOrCreateCustomer, findCustomerByName } from '../../db/customers';
import { splitCommand, splitPipeArgs } from '../parser';
import { CommandHandler } from '../types';

const USAGE = `Couldn't read that. Format:\nCUSTOMER ADD | <name> | <phone>\ne.g. CUSTOMER ADD | Ama | 055XXXXXXX`;

/**
 * CUSTOMER ADD | <name> | <phone>   (also: "customer add Ama 0551234567")
 */
export const handleCustomer: CommandHandler = async (business, rest) => {
  const { command: action, rest: afterAction } = splitCommand(rest);
  if (action !== 'ADD') return USAGE;

  let [name, phone] = splitPipeArgs(afterAction);
  // No separator: a trailing run of 8+ digits (spaces, dashes, + allowed) is the phone.
  const m = !phone && name?.match(/^(.*?\S)\s+(\+?\d[\d\s-]{7,})$/);
  if (m) [name, phone] = [m[1], m[2].trim()];
  if (!name) return USAGE;

  const existing = await findCustomerByName(business.id, name);
  if (!existing) {
    await findOrCreateCustomer(business.id, name, phone);
    return `Customer added: ${name}${phone ? ` (${phone})` : ''}`;
  }
  if (phone && !existing.phone) {
    await findOrCreateCustomer(business.id, name, phone);
    return `${existing.name} is already in your customer list — phone number saved (${phone}).`;
  }
  if (phone && existing.phone !== phone) {
    return `${existing.name} is already in your customer list with phone ${existing.phone} (not changed).`;
  }
  return `${existing.name} is already in your customer list.`;
};
