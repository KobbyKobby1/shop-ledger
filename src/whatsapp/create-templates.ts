// Submits Shop Ledger's message templates to Meta for approval: npm run templates
// Needs WHATSAPP_TOKEN and WHATSAPP_BUSINESS_ACCOUNT_ID in .env. Approval
// usually takes minutes to a day; check WhatsApp Manager > Message templates.
// Once approved, set each template's env var (printed below) to its name.
import dotenv from 'dotenv';
import { TEMPLATES } from './notify';

dotenv.config();

const { WHATSAPP_TOKEN, WHATSAPP_BUSINESS_ACCOUNT_ID, WHATSAPP_API_VERSION = 'v20.0' } = process.env;

async function main() {
  if (!WHATSAPP_TOKEN || !WHATSAPP_BUSINESS_ACCOUNT_ID) {
    console.error('Set WHATSAPP_TOKEN and WHATSAPP_BUSINESS_ACCOUNT_ID in .env first.');
    process.exit(1);
  }
  for (const t of Object.values(TEMPLATES)) {
    const res = await fetch(`https://graph.facebook.com/${WHATSAPP_API_VERSION}/${WHATSAPP_BUSINESS_ACCOUNT_ID}/message_templates`, {
      method: 'POST',
      signal: AbortSignal.timeout(30_000),
      headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: t.name,
        language: process.env.WHATSAPP_TEMPLATE_LANG ?? 'en',
        category: 'UTILITY',
        components: [
          { type: 'BODY', text: t.body, example: { body_text: [t.example] } },
          { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: t.buttonText }] },
        ],
      }),
    });
    const json = (await res.json().catch(() => ({}))) as { id?: string; status?: string; error?: { message?: string; error_user_msg?: string } };
    if (res.ok) console.log(`✓ ${t.name}: submitted (${json.status ?? 'PENDING'}). When approved, set ${t.env}=${t.name}`);
    else console.log(`✗ ${t.name}: ${json.error?.error_user_msg ?? json.error?.message ?? res.status} (if it already exists, just set ${t.env}=${t.name})`);
  }
}

main();
