import { getExceptions } from '../../reports/exceptions';
import { CommandHandler } from '../types';

/** EXCEPTIONS -> everything that needs attention, most urgent first. */
export const handleExceptions: CommandHandler = async (business) => {
  const lines = await getExceptions(business.id);
  if (!lines.length) return '✅ Nothing needs attention right now.';
  return {
    text: ['NEEDS ATTENTION', ...lines.map((l) => `⚠️ ${l}`)].join('\n'),
    options: [
      { id: 'REMIND', title: 'Remind someone' },
      { id: 'OWED', title: 'Who owes me' },
    ],
  };
};
